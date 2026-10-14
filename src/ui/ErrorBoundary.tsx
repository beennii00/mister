import { Component, type ErrorInfo, type ReactNode } from 'react';
import { downloadSave, exportableSave } from '../game/save';

/** Límite de errores: si la interfaz falla, se ve un aviso con salida y la partida no se toca. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[MÍSTER] Error de interfaz:', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    const raw = exportableSave();
    return (
      <div className="gameover" role="alert">
        <div className="go-card">
          <span className="kicker kicker-red">Error inesperado</span>
          <h1 className="recovery-title">Algo ha fallado</h1>
          <p className="go-reason">La pantalla no se ha podido dibujar. Tu partida está a salvo: se guarda después de cada acción y no se ha borrado.</p>
          <p className="muted small"><code>{this.state.error.message.slice(0, 180)}</code></p>
          <div className="recovery-actions">
            <button className="btn btn-primary" onClick={() => location.reload()}>Recargar</button>
            {raw && <button className="btn btn-ghost" onClick={() => downloadSave(raw)}>Descargar mi partida</button>}
          </div>
        </div>
      </div>
    );
  }
}
