// Công cụ CI "nhắc khi hai PR cùng sửa một tệp".
// Chạy: node tools/pr-overlap/main.mjs
// Chỉ đọc GitHub REST API bằng fetch có sẵn của Node 24, không phụ thuộc gói ngoài.
// Mọi lỗi API / thiếu quyền ghi bình luận đều chỉ ghi cảnh báo, không làm đỏ CI.

import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  BOT_LOGIN,
  MARKER,
  buildComment,
  buildNoOverlapComment,
  buildSummary,
  extractFilePaths,
  findOverlaps,
  isDependabotLogin,
} from './overlap.mjs';

const API_VERSION = '2022-11-28';
const PER_PAGE = 100;
const MAX_PAGES = 100;

function writeSummaryToFile(env, markdown, warn) {
  if (!env.GITHUB_STEP_SUMMARY) return;
  try {
    appendFileSync(env.GITHUB_STEP_SUMMARY, markdown.endsWith('\n') ? markdown : `${markdown}\n`);
  } catch (err) {
    warn(`[pr-overlap] Không ghi được GITHUB_STEP_SUMMARY: ${err?.message || err}`);
  }
}

/**
 * Chạy toàn bộ luồng. Nhận fetch/env để kiểm thử.
 * Không bao giờ ném lỗi ra ngoài (trả về { warnings, note, ... }).
 */
export async function run({
  fetch: fetchImpl = globalThis.fetch,
  env = process.env,
  log = console.log,
  warn = console.warn,
} = {}) {
  const warnings = [];
  const state = { currentNumber: undefined, dependabot: false, overlaps: [], note: '' };

  const addWarning = (message) => {
    const line = String(message).replace(/[\r\n]+/g, ' ');
    warnings.push(line);
    try {
      warn(`[pr-overlap] ${line}`);
    } catch {
      // bỏ qua lỗi logger
    }
  };

  const finish = (note) => {
    if (note) state.note = note;
    writeSummaryToFile(
      env,
      buildSummary({ ...state, warnings }),
      (m) => {
        try {
          warn(m);
        } catch {
          // bỏ qua
        }
      },
    );
    return { warnings, note: state.note, overlaps: state.overlaps };
  };

  // ---- Đọc dữ liệu sự kiện PR ----
  let event;
  try {
    if (!env.GITHUB_EVENT_PATH) throw new Error('thiếu biến môi trường GITHUB_EVENT_PATH');
    event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  } catch (err) {
    addWarning(`Không đọc được dữ liệu sự kiện: ${err?.message || err}`);
    return finish('Không đọc được sự kiện — bỏ qua.');
  }

  const pr = event?.pull_request;
  if (!pr || typeof pr.number !== 'number') {
    addWarning('Sự kiện không phải pull_request hoặc thiếu số PR.');
    return finish('Không phải sự kiện pull_request — bỏ qua.');
  }
  state.currentNumber = pr.number;
  const currentNumber = pr.number;
  const currentLogin = pr?.user?.login || '';

  if (isDependabotLogin(currentLogin)) {
    state.dependabot = true;
    log(`[pr-overlap] PR #${currentNumber} của dependabot — chỉ ghi summary rồi thoát.`);
    return finish('PR của dependabot — bỏ qua bình luận.');
  }

  const repo =
    env.GITHUB_REPOSITORY ||
    event?.repository?.full_name ||
    (event?.repository?.owner?.login && event?.repository?.name
      ? `${event.repository.owner.login}/${event.repository.name}`
      : '');
  if (!repo || !/^[^/\s]+\/[^/\s]+$/.test(repo)) {
    addWarning('Không xác định được repository (GITHUB_REPOSITORY).');
    return finish('Thiếu repository — bỏ qua.');
  }

  const token = env.GITHUB_TOKEN || env.GH_TOKEN || '';
  const apiBase = (env.GITHUB_API_URL || 'https://api.github.com').replace(/\/+$/, '');

  async function api(path, { method = 'GET', body } = {}) {
    const headers = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'pr-overlap-workflow',
      'X-GitHub-Api-Version': API_VERSION,
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetchImpl(`${apiBase}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (!response.ok) {
      const message =
        data && typeof data.message === 'string' ? data.message : `HTTP ${response.status}`;
      const err = new Error(`${method} ${path} → ${response.status}: ${message}`);
      err.status = response.status;
      throw err;
    }
    return { data, response };
  }

  async function paginate(path, query = '') {
    const items = [];
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const sep = path.includes('?') ? '&' : '?';
      const q = query ? `&${query}` : '';
      const { data, response } = await api(`${path}${sep}per_page=${PER_PAGE}&page=${page}${q}`);
      if (!Array.isArray(data)) break;
      items.push(...data);
      const link = response?.headers?.get?.('link') || '';
      if (link) {
        if (!/rel="next"/i.test(link)) break;
      } else if (data.length < PER_PAGE) {
        break;
      }
    }
    return items;
  }

  // ---- Lấy tệp của PR hiện tại ----
  let currentPaths = [];
  let discoveryIncomplete = false;
  try {
    const currentFiles = await paginate(`/repos/${repo}/pulls/${currentNumber}/files`);
    currentPaths = extractFilePaths(currentFiles);
  } catch (err) {
    discoveryIncomplete = true;
    addWarning(`Không lấy được tệp của PR hiện tại #${currentNumber}: ${err?.message || err}`);
  }

  // ---- Lấy mọi PR đang mở, rồi tệp của từng PR ----
  const openPrs = [];
  if (!discoveryIncomplete) {
    try {
      const pulls = await paginate(`/repos/${repo}/pulls`, 'state=open');
      for (const p of pulls) {
        if (!p || typeof p.number !== 'number') continue;
        openPrs.push(p);
      }
    } catch (err) {
      discoveryIncomplete = true;
      addWarning(`Không lấy được danh sách PR đang mở: ${err?.message || err}`);
    }
  }

  if (!discoveryIncomplete) {
    for (const p of openPrs) {
      if (p.number === currentNumber) continue;
      if (isDependabotLogin(p?.user?.login)) continue;
      try {
        const files = await paginate(`/repos/${repo}/pulls/${p.number}/files`);
        p.files = files;
      } catch (err) {
        discoveryIncomplete = true;
        addWarning(`Không lấy được tệp của PR #${p.number}: ${err?.message || err}`);
      }
    }
    state.overlaps = findOverlaps(currentPaths, openPrs, { currentNumber });
  }

  // ---- Ghi / sửa bình luận ----
  let note = '';
  try {
    if (discoveryIncomplete) {
      note =
        state.overlaps.length > 0
          ? 'Dữ liệu chưa đầy đủ (có lỗi API); bỏ qua thao tác bình luận để tránh sai.'
          : 'Dữ liệu chưa đầy đủ (có lỗi API); giữ nguyên bình luận cũ (nếu có).';
    } else if (!token) {
      addWarning('Thiếu token (GITHUB_TOKEN) — bỏ qua bình luận.');
      note = 'Thiếu token — bỏ qua bình luận.';
    } else {
      const comments = await paginate(`/repos/${repo}/issues/${currentNumber}/comments`);
      const existing =
        comments.find(
          (c) =>
            c &&
            c?.user?.login === BOT_LOGIN &&
            typeof c.body === 'string' &&
            c.body.includes(MARKER),
        ) || null;

      if (state.overlaps.length === 0 && !existing) {
        note = 'Không có tệp trùng và chưa từng bình luận — không đăng gì.';
      } else {
        const desired =
          state.overlaps.length > 0 ? buildComment(state.overlaps) : buildNoOverlapComment();
        if (existing) {
          if (existing.body === desired) {
            note = 'Bình luận cũ đã đúng nội dung — không sửa.';
          } else {
            await api(`/repos/${repo}/issues/comments/${existing.id}`, {
              method: 'PATCH',
              body: { body: desired },
            });
            note =
              state.overlaps.length > 0
                ? 'Đã cập nhật bình luận tại chỗ.'
                : 'Đã sửa bình luận cũ thành "không còn trùng".';
          }
        } else {
          await api(`/repos/${repo}/issues/${currentNumber}/comments`, {
            method: 'POST',
            body: { body: desired },
          });
          note = 'Đã đăng bình luận mới.';
        }
      }
    }
  } catch (err) {
    addWarning(
      `Không ghi được bình luận (có thể token chỉ đọc hoặc PR từ fork): ${err?.message || err}`,
    );
    note = 'Không ghi được bình luận (chỉ cảnh báo, vẫn thoát 0).';
  }

  log(`[pr-overlap] #${currentNumber}: ${state.overlaps.length} PR trùng tệp. ${note}`);
  return finish(note);
}

const isDirectRun =
  typeof process.argv[1] === 'string' &&
  process.argv[1].length > 0 &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isDirectRun) {
  run({
    fetch: globalThis.fetch,
    env: process.env,
    log: (m) => console.log(m),
    warn: (m) => console.warn(m),
  })
    .catch((err) => {
      console.warn(`[pr-overlap] Lỗi không mong đợi: ${err?.message || err}`);
    })
    .finally(() => {
      // Chỉ cảnh báo: không bao giờ làm đỏ CI
      process.exitCode = 0;
    });
}
