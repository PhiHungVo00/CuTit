import test from 'node:test';
import assert from 'node:assert/strict';
import { PACKAGE, RELEASE_CERT_SHA256, versionToBuild, validateCandidateVersion, verifyCertificate,
  verifyBadging, verifyManifestXml, verifyResources, verifyArchive, verifyGateRun, collectGateEvidence, validateGateEvidence } from './verify-rn-apk-release.mjs';

const version = '1.1.0';
const build = 1001000;
const channel = (v, b) => ({ latestVersion: v, latestBuild: b });
const cert = 'Verifies\nVerified using v2 scheme (APK Signature Scheme v2): true\nNumber of signers: 1\nSigner #1 certificate SHA-256 digest: ' + RELEASE_CERT_SHA256;
const badging = `package: name='${PACKAGE}' versionCode='${build}' versionName='${version}'\nsdkVersion:'24'\ntargetSdkVersion:'36'\nnative-code: 'arm64-v8a' 'x86_64'\n`;
const xml = '      A: android:allowBackup(0x01010280)=(type 0x12)0x0\n      A: android:usesCleartextTraffic(0x010104ec)=(type 0x12)0x0\n';
const res = `        resource 0x7f010001 ${PACKAGE}:string/cutit_release_profile: t=0x03 d=0x0001 (s=0x08 r=0x00)\n          (string8) "production"\n        resource 0x7f010002 ${PACKAGE}:string/google_app_id: t=0x03 d=0x0002 (s=0x08 r=0x00)\n          (string8) "synthetic"\n`;
const archive = [
  'AndroidManifest.xml', 'assets/index.android.bundle', 'assets/exercise.container.bundle',
  'lib/arm64-v8a/libreactnative.so', 'lib/arm64-v8a/libhermes.so',
  'lib/x86_64/libreactnative.so', 'lib/x86_64/libhermes.so'
].join('\n');

test('versionCode theo quy tắc x.y.z, không có ép lùi/ngoài giới hạn', () => {
  assert.equal(versionToBuild('1.0.70'), 1000070);
  assert.equal(versionToBuild(version), build);
  assert.equal(versionToBuild('0.0.0', true), 0);
  for (const bad of ['0.0.0', '01.1.0', '1.1000.0', '1.0.1000', '2100.0.1', '1.0', '1.1.0\n', ' 1.1.0', '999999999999999999.0.0']) {
    assert.throws(() => versionToBuild(bad), undefined, bad);
  }
});

test('ứng viên phải cao hơn cả APK cũ và kênh RN đã đăng, manifest sai thì từ chối', () => {
  const live = { apk: channel('1.0.70', 1000070) };
  assert.equal(validateCandidateVersion(version, live), build);
  assert.throws(() => validateCandidateVersion('1.0.70', live));
  assert.throws(() => validateCandidateVersion('1.0.69', live));
  assert.throws(() => validateCandidateVersion(version, { ...live, rn: channel('1.1.1', 1001001) }));
  for (const malformed of [{}, { apk: channel('1.0.70', 70) }, { ...live, rn: null }, { apk: channel('1.0.70', -1) }]) {
    assert.throws(() => validateCandidateVersion(version, malformed));
  }
});

test('chỉ chữ ký v2 hợp lệ, đúng một signer cùng cert phát hành cũ', () => {
  assert.doesNotThrow(() => verifyCertificate(cert));
  for (const bad of [
    cert.replace('Verifies', 'DOES NOT VERIFY'),
    cert.replace('v2 scheme (APK Signature Scheme v2): true', 'v2 scheme (APK Signature Scheme v2): false'),
    cert.replace(RELEASE_CERT_SHA256, '0'.repeat(64)),
    cert.replace('Number of signers: 1', 'Number of signers: 2'),
    cert + '\nSigner #2 certificate SHA-256 digest: ' + RELEASE_CERT_SHA256
  ]) assert.throws(() => verifyCertificate(bad));
});

test('production cùng ID cũ, không debug/fixture/SDK sai/thiếu arm64, đúng build', () => {
  assert.deepEqual(verifyBadging(badging, version), { build, abis: ['arm64-v8a', 'x86_64'] });
  for (const bad of [
    badging.replace(PACKAGE, PACKAGE + '.rn'), badging.replace(PACKAGE, PACKAGE + '.migrationfixture'),
    badging.replace(String(build), '1000070'), badging.replace(version, '1.0.70'),
    badging.replace("sdkVersion:'24'", "sdkVersion:'23'"), badging.replace("targetSdkVersion:'36'", "targetSdkVersion:'35'"),
    badging + 'application-debuggable\n', badging.replace("'arm64-v8a' ", '')
  ]) assert.throws(() => verifyBadging(bad, version));
});

test('production phải tắt cleartext và backup, không debuggable', () => {
  assert.doesNotThrow(() => verifyManifestXml(xml));
  assert.throws(() => verifyManifestXml(xml.replace('usesCleartextTraffic(0x010104ec)=(type 0x12)0x0', 'usesCleartextTraffic(0x010104ec)=(type 0x12)0xffffffff')));
  assert.throws(() => verifyManifestXml(xml.replace(/.*allowBackup.*\n/, '')));
  assert.throws(() => verifyManifestXml(xml + '      A: android:debuggable(0x0101000f)=(type 0x12)0xffffffff\n'));
});

test('marker production và cấu hình Firebase thật ở dạng resource; fixture hoặc thiếu cấu hình không qua', () => {
  assert.doesNotThrow(() => verifyResources(res));
  assert.throws(() => verifyResources(res.replace('production', 'migration-fixture')));
  assert.throws(() => verifyResources(res.replace('google_app_id', 'other')));
  assert.throws(() => verifyResources(res + res));
});

test('APK là RN native thật với bundle remote/offline, Hermes/ABI; không phải Web Capacitor, không ZIP mơ hồ', () => {
  assert.doesNotThrow(() => verifyArchive(archive));
  for (const bad of [
    archive.replace('assets/index.android.bundle', 'assets/public/index.html'),
    archive.replace('assets/exercise.container.bundle', 'assets/missing.bundle'),
    archive.replace('lib/arm64-v8a/libhermes.so', 'lib/arm64-v8a/other.so'),
    archive + '\nassets/capacitor.config.json', archive + '\nassets/public/index.html',
    archive + '\nassets/../unexpected', archive + '\nassets/index.android.bundle'
  ]) assert.throws(() => verifyArchive(bad));
});

const SOURCE='a'.repeat(40), REPO='PhiHungVo00/CuTit';
const wfSpecs = [
  ['ci.yml','push','verify',['Tổng hợp các bước bắt buộc']],
  ['mobile-rn-apk.yml','workflow_dispatch','android-smoke',['Kiểm thử Jest React Native với Gateway thử thật','Smoke React Native','Smoke gọi thoại']],
  ['mobile-rn-ios.yml','workflow_dispatch','ios-smoke',['Dựng app React Native và chạy đăng ký/đăng nhập thật']],
  ['mobile-rn-migration.yml','workflow_dispatch','legacy-android-upgrade',['Khởi động AVD riêng Android 35 và cài đè thật giữ dữ liệu']]
];
function fixture(index=0) {
  const [file,event,job,steps]=wfSpecs[index];
  const path='.github/workflows/'+file;
  const workflow={id:100+index,path,state:'active'};
  const run={id:200+index,run_number:20,run_attempt:2,path,workflow_id:workflow.id,head_sha:SOURCE,
    head_branch:'main',event,repository:{full_name:REPO},head_repository:{full_name:REPO},status:'completed',conclusion:'success'};
  const j={id:300+index,name:job,run_id:run.id,run_attempt:run.run_attempt,head_sha:SOURCE,status:'completed',conclusion:'success',
    steps:steps.map(name=>({name,status:'completed',conclusion:'success'}))};
  return {source:SOURCE,gate:{file,event,job,steps},workflow,run,jobs:{jobs:[j]}};
}
test('cổng ký kiểm workflow/job/attempt/step thật trên đúng SHA main và repo',()=>{
  for(let i=0;i<wfSpecs.length;i++) {
    const f=fixture(i);
    const actual=verifyGateRun(f);
    assert.equal(actual.runId,f.run.id);
    for(const override of [
      {head_sha:'b'.repeat(40)},{head_branch:'not-main'},{event:'pull_request'},{path:'wrong'},{workflow_id:999},
      {head_repository:{full_name:'other/fork'}},{repository:{full_name:'other/fork'}},{status:'in_progress',conclusion:null},
      {status:'completed',conclusion:'skipped'},{conclusion:'failure'},{conclusion:'cancelled'}
    ]) assert.throws(()=>verifyGateRun({...f,run:{...f.run,...override}}));
    const j=f.jobs.jobs[0];
    for(const jobs of [[],[j,j],[{...j,status:'completed',conclusion:'skipped'}],[{...j,run_attempt:1}],[{...j,head_sha:'b'.repeat(40)}],
      [{...j,steps:[]}],[{...j,steps:j.steps.map(x=>({...x,conclusion:'skipped'}))}]]) {
      assert.throws(()=>verifyGateRun({...f,jobs:{jobs}}));
    }
    assert.throws(()=>verifyGateRun({...f,workflow:{...f.workflow,state:'disabled_manually'}}));
  }
});
test('thu thập lần chạy mới nhất, 4 cổng bắt buộc; không chọn green cũ khi lần mới đang chạy',()=>{
  const fs=wfSpecs.map((_,i)=>fixture(i));
  const api=new Map();
  const prefix='repos/'+REPO+'/actions';
  for(const f of fs){
    api.set(prefix+'/workflows/'+f.gate.file,f.workflow);
    api.set(prefix+'/workflows/'+f.workflow.id+'/runs?head_sha='+SOURCE+'&branch=main&event='+f.gate.event+'&per_page=100',{workflow_runs:[f.run]});
    api.set(prefix+'/runs/'+f.run.id,f.run);
    api.set(prefix+'/runs/'+f.run.id+'/attempts/'+f.run.run_attempt+'/jobs?per_page=100',f.jobs);
  }
  const read=path=>{ if(!api.has(path))throw Error('no evidence'); return api.get(path); };
  const proof=collectGateEvidence(SOURCE,REPO,read);
  assert.equal(proof.checks.length,4);
  assert.deepEqual(validateGateEvidence(proof,SOURCE),proof);
  assert.throws(()=>validateGateEvidence({...proof,checks:proof.checks.slice(1)},SOURCE));
  assert.throws(()=>validateGateEvidence({...proof,sourceCommit:'b'.repeat(40)},SOURCE));
  assert.throws(()=>validateGateEvidence({...proof,checks:[proof.checks[0],...proof.checks.slice(0,3)]},SOURCE));
  const f=fs[3];
  const listPath=prefix+'/workflows/'+f.workflow.id+'/runs?head_sha='+SOURCE+'&branch=main&event='+f.gate.event+'&per_page=100';
  const newer={...f.run,id:999,run_number:21,run_attempt:1,status:'in_progress',conclusion:null};
  api.set(listPath,{workflow_runs:[f.run,newer]});
  api.set(prefix+'/runs/'+newer.id,newer);
  api.set(prefix+'/runs/'+newer.id+'/attempts/1/jobs?per_page=100',{jobs:[]});
  assert.throws(()=>collectGateEvidence(SOURCE,REPO,read));
  api.set(listPath,{workflow_runs:[]});
  assert.throws(()=>collectGateEvidence(SOURCE,REPO,read));
  assert.throws(()=>collectGateEvidence(SOURCE,'other/fork',read));
});
