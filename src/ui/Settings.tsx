// Ajustes de este navegador y copia manual de la partida.
import { useState } from 'react';
import { downloadSave, exportableSave } from '../game/save';
import { Icon, Modal } from './kit';
import { loadPrefs, savePrefs, type Prefs } from './prefs';

function Choice<K extends keyof Prefs>({ name, label, value, options, onChange }: {
  name: K; label: string; value: Prefs[K]; options: { value: Prefs[K]; label: string }[]; onChange: (k: K, v: Prefs[K]) => void;
}) {
  return (
    <fieldset className="settings-group">
      <legend>{label}</legend>
      <div className="settings-options">
        {options.map((o) => (
          <label key={String(o.value)} className={value === o.value ? 'on' : ''}>
            <input type="radio" name={name} checked={value === o.value} onChange={() => onChange(name, o.value)} />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function SettingsModal({ onClose }: { onClose: () => void }) {
  const [prefs, setPrefs] = useState(loadPrefs);
  const change = <K extends keyof Prefs>(k: K, v: Prefs[K]) => {
    const next = { ...prefs, [k]: v };
    setPrefs(next);
    savePrefs(next);
  };
  const raw = exportableSave();
  return (
    <Modal onClose={onClose} labelledBy="settings-title">
      <div className="settings">
        <span className="kicker">Ajustes de este navegador</span>
        <h2 id="settings-title">Ajustes</h2>
        <Choice name="speed" label="Velocidad del partido al empezar" value={prefs.speed} onChange={change}
          options={[{ value: 1, label: 'x1 · se sigue el balón' }, { value: 3, label: 'x3' }, { value: 8, label: 'x8 · solo el resultado' }]} />
        <Choice name="motion" label="Animaciones" value={prefs.motion} onChange={change}
          options={[{ value: 'sistema', label: 'Las del sistema' }, { value: 'reducido', label: 'Reducidas' }]} />
        <div className="settings-group">
          <span className="legend">Privacidad</span>
          <p className="small muted">No hay cuentas: tu partida y tus logros viven solo en este navegador. Si la narrativa con IA está activa, el servidor envía a Anthropic hechos de la partida (resultados, nombres de clubes y jugadores ficticios y el nombre de míster que escribiste) para redactar los textos. Las preferencias de esta pantalla tampoco salen de tu navegador.</p>
        </div>
        <div className="settings-group">
          <span className="legend">Tu partida</span>
          <p className="small muted">Se guarda sola en este navegador tras cada acción. Descarga una copia para no perderla si borras los datos del navegador o para llevarla a otro equipo (se carga con «Importar partida» en la pantalla de inicio).</p>
          <button className="btn btn-ghost" disabled={!raw} onClick={() => raw && downloadSave(raw)}><Icon name="arrowDown" size={14} /> Descargar copia de la partida</button>
        </div>
      </div>
    </Modal>
  );
}
