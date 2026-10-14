import { useRef, useState } from 'react';
import type { Career } from '../game/types';
import { downloadSave, exportableSave, interpretSave, restoreBackup } from '../game/save';
import { Icon } from './kit';

/** Botón para cargar un .json exportado. Valida y migra antes de aceptar nada. */
export function ImportButton({ onLoaded, onError, label = 'Importar partida' }: { onLoaded: (c: Career) => void; onError: (msg: string) => void; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className="btn btn-ghost" onClick={() => input.current?.click()}><Icon name="arrowUp" size={14} /> {label}</button>
      <input
        ref={input} type="file" accept="application/json,.json" hidden
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          const res = interpretSave(await file.text());
          if (res.status === 'ok') onLoaded(res.career);
          else onError(res.status === 'future' ? 'Ese archivo es de una versión más reciente de MÍSTER.' : `No se puede cargar: ${res.reason}.`);
        }}
      />
    </>
  );
}

/** Se muestra cuando la partida guardada no se puede abrir. Nunca borra nada. */
export function Recovery({ problem, onNew, onRestored }: {
  problem: { status: 'corrupt'; reason: string } | { status: 'future'; schema: number };
  onNew: () => void;
  onRestored: (c: Career) => void;
}) {
  const [error, setError] = useState('');
  const backup = restoreBackup();
  const raw = exportableSave();
  return (
    <div className="gameover">
      <div className="go-card">
        <span className="kicker kicker-amber"><Icon name="alert" size={14} /> Partida guardada</span>
        <h1 className="recovery-title">{problem.status === 'future' ? 'Partida más reciente' : 'No se pudo abrir'}</h1>
        <p className="go-reason">
          {problem.status === 'future'
            ? `Esta partida se guardó con una versión más reciente de MÍSTER (formato ${problem.schema}).`
            : `El guardado está dañado: ${problem.reason}.`}
        </p>
        <p className="muted small">Tu partida <b>no se ha borrado</b>: hay una copia intacta en este navegador. Descárgala antes de empezar otra carrera.</p>
        <div className="recovery-actions">
          {raw && <button className="btn btn-primary" onClick={() => downloadSave(raw, 'mister-partida-danada')}><Icon name="arrowDown" size={14} /> Descargar copia</button>}
          {backup && <button className="btn btn-ghost" onClick={() => onRestored(backup)}>Restaurar copia de seguridad ({backup.manager}, temporada {backup.season})</button>}
          <ImportButton onLoaded={onRestored} onError={setError} />
          <button className="btn btn-ghost" onClick={onNew}>Empezar una carrera nueva</button>
        </div>
        {error && <p className="neg small" role="alert">{error}</p>}
      </div>
    </div>
  );
}
