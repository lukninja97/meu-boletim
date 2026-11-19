/** Aviso exibido onde o coordenador entra em uma tela de lançamento do professor. */
export const ReadOnlyNotice = ({ what }: { what: string }) => (
  <div className="rounded-md border bg-muted px-4 py-3 text-sm text-muted-foreground">
    Você está como <strong>coordenador</strong>: {what} em modo somente leitura.
    O lançamento é feito pelo professor.
  </div>
);
