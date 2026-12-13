import { useState } from 'react';
import { Button } from '@vietlearning/ui';
import type { AdminClient } from '@vietlearning/api-client/admin';
import type { ContentExportQuery } from '@vietlearning/contracts/api/content-import';
import { useI18n } from '../../i18n';
import { contentError } from '../api';
import { importCopy } from './copy';
import { downloadJson } from './download';
import './import.css';

export function ExportPanel({ unit, request }: { unit: string; request: AdminClient['contentExport'] }) {
  const { lang, t } = useI18n();
  const copy = importCopy(lang);
  const [state, setState] = useState<ContentExportQuery['state']>('current');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function download() {
    setBusy(true);
    setError('');
    try {
      downloadJson(`cutit-${unit}-${state}.json`, await request({ unit, state }));
    } catch (err) {
      setError(contentError(t, err));
    } finally {
      setBusy(false);
    }
  }
  return <div className="content-group">
    <div className="content-export-controls">
      <label>{copy.exportState}
        <select value={state} disabled={busy} onChange={(event) => setState(event.target.value === 'approved' ? 'approved' : 'current')}>
          <option value="current">{copy.current}</option>
          <option value="approved">{copy.approved}</option>
        </select>
      </label>
      <Button type="button" variant="secondary" disabled={busy} onClick={() => void download()}>{busy ? copy.downloading : copy.export}</Button>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
  </div>;
}
