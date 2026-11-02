import LoadingSquares from './LoadingSquares';

/** Carga de una pantalla del CRM al cambiar de pestaña: los 3 puntitos, grandes y centrados en el área de contenido. */
export default function PageLoading() {
  return (
    <div className="flex items-center justify-center min-h-[60vh]">
      <LoadingSquares size={96} />
    </div>
  );
}
