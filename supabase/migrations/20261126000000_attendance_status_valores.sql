-- A tela de presença grava status mais detalhados para faltas parciais
-- (`parcial`, `atraso`, `saida_antecipada`). A constraint original só aceitava
-- `presente` e `falta`, então qualquer dia com falta parcial falhava inteiro
-- no upsert e a chamada não era salva.
alter table public.attendance drop constraint if exists attendance_status_check;

alter table public.attendance
  add constraint attendance_status_check
  check (status in ('presente', 'falta', 'parcial', 'atraso', 'saida_antecipada'));
