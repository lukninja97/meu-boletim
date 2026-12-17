import {
  formatDate,
  formatDateTime,
  measureLabel,
  type AttendanceReport,
  type ReportContent,
  type ReportSignature,
  type ReportSnapshot,
  type ReportType,
} from "@/lib/attendance-reports";

export interface ReportDocument {
  report_type: ReportType;
  snapshot: ReportSnapshot;
  content: ReportContent;
  signatures: ReportSignature[];
  status?: string;
}

const escapeHtml = (value: unknown): string =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const logoUrl = () =>
  typeof window !== "undefined" ? new URL("/favicon.svg", window.location.origin).href : "/favicon.svg";

const BASE_CSS = `
  @page { size: A4 landscape; margin: 6mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { font-family: Arial, Helvetica, sans-serif; color: #111827; background: #e5e7eb; }
  .sheet {
    background: #fff; width: 285mm; min-height: 198mm; margin: 0 auto;
    padding: 6mm 7mm; font-size: 8.5pt; display: flex; flex-direction: column;
    position: relative;
  }
  @media screen {
    body { padding: 12px; }
    .sheet { box-shadow: 0 2px 14px rgba(0, 0, 0, .25); }
  }
  @media print {
    html, body { background: #fff; }
    .sheet { width: 100%; min-height: auto; margin: 0; padding: 0; box-shadow: none; }
  }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 4mm; border-bottom: 0.5mm solid #111827; padding-bottom: 2mm; }
  .head-logo { width: 16mm; height: 16mm; object-fit: contain; }
  .head-school { text-align: center; flex: 1; }
  .head-school strong { display: block; font-size: 13pt; }
  .head-school span { font-size: 9pt; color: #374151; }
  .head-form { text-align: right; font-size: 7pt; color: #374151; line-height: 1.35; }
  h1 { text-align: center; font-size: 12.5pt; margin: 3mm 0 2.5mm; letter-spacing: .2px; }
  table.fields { width: 100%; border-collapse: collapse; margin-bottom: 3mm; }
  .fields th, .fields td { border: 0.35mm solid #9ca3af; padding: 1.1mm 1.6mm; vertical-align: middle; }
  .fields th { background: #f3f4f6; font-size: 6.8pt; text-transform: uppercase; text-align: left; width: 14%; }
  .fields td { font-size: 9pt; }
  table.grid { width: 100%; border-collapse: collapse; margin-bottom: 2.5mm; }
  .grid th, .grid td { border: 0.35mm solid #6b7280; padding: 1.3mm; vertical-align: middle; }
  .grid th { background: #e5e7eb; font-size: 6.5pt; text-transform: uppercase; text-align: left; }
  .grid td { font-size: 7.8pt; }
  .grid td.num, .grid th.num { text-align: center; }
  p.text { font-size: 8pt; line-height: 1.45; margin: 1.5mm 0 2.5mm; text-align: justify; }
  .alert-title { font-weight: 700; font-size: 10pt; margin: 0 0 1mm; }
  .box { border: 0.35mm solid #6b7280; padding: 1.8mm 2.2mm; min-height: 17mm; margin-bottom: 2.2mm; }
  .box strong { display: block; font-size: 7.8pt; margin-bottom: 1mm; }
  .box p { margin: 0; font-size: 8.3pt; white-space: pre-wrap; line-height: 1.4; }
  .measures { font-size: 8.2pt; margin: 0 0 2mm; }
  .signatures { display: flex; gap: 5mm; margin-top: auto; padding-top: 5mm; }
  .sig { flex: 1; text-align: center; min-width: 0; }
  .sig-line { border-top: 0.35mm solid #111827; margin: 0 3mm 1.2mm; height: 9mm; }
  .sig-role { font-size: 7pt; font-weight: 700; text-transform: uppercase; }
  .sig-name { font-size: 8pt; font-weight: 600; margin-top: .6mm; }
  .sig-meta { font-size: 6.4pt; color: #374151; margin-top: .5mm; line-height: 1.3; }
  .sig-pending { font-size: 6.6pt; color: #b45309; margin-top: .6mm; }
  .sig-inline { font-weight: 700; }
  .sig-inline-date { font-size: 6.4pt; color: #4b5563; }
  .footer { display: flex; justify-content: space-between; gap: 3mm; border-top: 0.3mm solid #9ca3af; margin-top: 3mm; padding-top: 1.2mm; font-size: 6.4pt; color: #4b5563; }
  .format { text-align: center; font-size: 7.5pt; margin-top: 1mm; }
`;

function headerHtml(snapshot: ReportSnapshot): string {
  return `
    <div class="head">
      <img class="head-logo" src="${logoUrl()}" alt="Logo" />
      <div class="head-school">
        <strong>${escapeHtml(snapshot.schoolName)}</strong>
        <span>${escapeHtml(snapshot.unit)}</span>
      </div>
      <div class="head-form">
        <div>${escapeHtml(snapshot.formCode)}</div>
        <div>${escapeHtml(formatDateTime(snapshot.generatedAt))}</div>
      </div>
    </div>
  `;
}

function signedBlock(
  label: string,
  role: "aluno" | "docente" | "coordenador" | null,
  signatures: ReportSignature[]
): string {
  if (!role) {
    return `
      <div class="sig">
        <div class="sig-line"></div>
        <div class="sig-role">${escapeHtml(label)}</div>
        <div class="sig-meta">&nbsp;</div>
      </div>
    `;
  }
  const signature = signatures.find((item) => item.role === role);
  if (!signature) {
    return `
      <div class="sig">
        <div class="sig-line"></div>
        <div class="sig-role">${escapeHtml(label)}</div>
        <div class="sig-pending">Pendente de assinatura</div>
      </div>
    `;
  }
  return `
    <div class="sig">
      <div class="sig-line"></div>
      <div class="sig-role">${escapeHtml(label)}</div>
      <div class="sig-name">${escapeHtml(signature.signer_name)}</div>
      <div class="sig-meta">
        ${escapeHtml(formatDateTime(signature.signed_at))}<br />
        Código ${escapeHtml(signature.verification_code)}
      </div>
    </div>
  `;
}

function footerHtml(reportType: ReportType, snapshot: ReportSnapshot): string {
  return `
    <div class="footer">
      <span>${escapeHtml(snapshot.formCode)}</span>
      <span>
        Documento emitido eletronicamente pelo Sistema Escolar${
          snapshot.issuedByName ? ` por ${escapeHtml(snapshot.issuedByName)}` : ""
        }. Assinaturas eletrônicas simples identificadas por código de verificação.
      </span>
      <span>${escapeHtml(
        reportType === "controle_frequencia"
          ? "Controle de Frequência do Aluno"
          : "Acompanhamento Pedagógico"
      )}</span>
    </div>
  `;
}

interface ThresholdRow {
  date: string;
  pct: number;
  missed: number;
}

const ABSENCE_THRESHOLDS = [10, 15, 20, 25];

/**
 * Histórico do Controle de Frequência: uma linha por faixa atingida (10%, 15%,
 * 20% e 25%), com a data em que a soma de faltas cruzou a faixa e o total de
 * faltas acumulado até aquela data.
 */
function thresholdHistory(subject: ReportSubjectSnapshot): ThresholdRow[] {
  const reference = Number(subject.referenceLessons) || 0;
  if (reference <= 0) return [];

  const days = [...subject.missedDays]
    .filter((day) => day.missed > 0)
    .sort((a, b) => {
      if (a.dateIso && b.dateIso) return a.dateIso.localeCompare(b.dateIso);
      return a.date.localeCompare(b.date, "pt-BR");
    });

  const rows: ThresholdRow[] = [];
  let cumulative = 0;
  let next = 0;
  for (const day of days) {
    cumulative += day.missed;
    const pct = (cumulative / reference) * 100;
    while (next < ABSENCE_THRESHOLDS.length && pct >= ABSENCE_THRESHOLDS[next]) {
      const threshold = ABSENCE_THRESHOLDS[next];
      // Faltas necessárias para atingir a faixa (ex.: 10% de 120 aulas = 12).
      const missedAtThreshold = Math.ceil((reference * threshold) / 100);
      rows.push({ date: day.date, pct: threshold, missed: missedAtThreshold });
      next += 1;
    }
    if (next >= ABSENCE_THRESHOLDS.length) break;
  }
  return rows;
}

function controleFrequenciaHtml(doc: ReportDocument): string {
  const { snapshot, content, signatures } = doc;
  const subject = snapshot.subjects[0];
  if (!subject) return "";

  const history = thresholdHistory(subject);
  const docenteSignature = signatures.find((item) => item.role === "docente");
  const alunoSignature = signatures.find((item) => item.role === "aluno");
  const coordenadorSignature = signatures.find((item) => item.role === "coordenador");
  const signatureCell = (signature: ReportSignature | undefined) =>
    signature
      ? `<span class="sig-inline">Assinado</span><br /><span class="sig-inline-date">${escapeHtml(
          formatDateTime(signature.signed_at)
        )}</span>`
      : "";
  const docenteCell = signatureCell(docenteSignature);
  const coordenadorCell = signatureCell(coordenadorSignature);
  const alunoCell = signatureCell(alunoSignature);
  const orientationDate = alunoSignature ? escapeHtml(formatDate(alunoSignature.signed_at)) : "";

  const rows = history.length
    ? history
        .map(
          (row) => `
            <tr>
              <td class="num">${escapeHtml(row.date)}</td>
              <td class="num">${escapeHtml(row.pct)}%</td>
              <td class="num">${escapeHtml(row.missed)}</td>
              <td>${docenteCell}</td>
              <td>${coordenadorCell}</td>
              <td></td>
              <td>${alunoCell}</td>
              <td class="num">${orientationDate}</td>
              <td></td>
            </tr>
          `
        )
        .join("")
    : `
      <tr>
        <td class="num">&mdash;</td>
        <td class="num">&mdash;</td>
        <td class="num">${escapeHtml(subject.missedLessons)}</td>
        <td>${docenteCell}</td>
        <td>${coordenadorCell}</td>
        <td></td>
        <td>${alunoCell}</td>
        <td class="num">${orientationDate}</td>
        <td></td>
      </tr>
    `;

  const acao = content.acaoPedagogica?.trim();

  return `
    <div class="sheet">
      ${headerHtml(snapshot)}
      <h1>${escapeHtml(snapshot.title)}</h1>

      <table class="fields">
        <tr>
          <th>Aluno(a)</th>
          <td colspan="3">${escapeHtml(snapshot.studentName)}</td>
          <th>Turma</th>
          <td>${escapeHtml(snapshot.className)}</td>
        </tr>
        <tr>
          <th>Docente</th>
          <td colspan="3">${escapeHtml(subject.teacherName ?? "—")}</td>
          <th>Unidade Curricular</th>
          <td>${escapeHtml(`${subject.code} - ${subject.name}`)}</td>
        </tr>
        <tr>
          <th>Total de Aulas</th>
          <td>${escapeHtml(subject.referenceLessons)}</td>
          <th>Limite de Faltas</th>
          <td>25%</td>
          <th>Faltas no Período</th>
          <td>${escapeHtml(subject.missedLessons)} aula${subject.missedLessons === 1 ? "" : "s"} / ${escapeHtml(
            subject.absencePct.toLocaleString("pt-BR", { maximumFractionDigits: 1 })
          )}%</td>
        </tr>
      </table>

      <table class="grid">
        <thead>
          <tr>
            <th class="num">Data</th>
            <th class="num">%</th>
            <th class="num">Faltas</th>
            <th>Docente</th>
            <th>Coordenação</th>
            <th>Analista de Qualidade de Vida</th>
            <th>Aluno / Responsável</th>
            <th>Data da orientação</th>
            <th>Ação pedagógica</th>
          </tr>
        </thead>
        <tbody>
          ${rows}
          ${
            acao
              ? `<tr><td colspan="9"><strong>Ação pedagógica:</strong> ${escapeHtml(acao)}</td></tr>`
              : ""
          }
          <tr>
            <td colspan="1"><strong>TOTAL</strong></td>
            <td class="num"><strong>${escapeHtml(
              subject.absencePct.toLocaleString("pt-BR", { maximumFractionDigits: 1 })
            )}%</strong></td>
            <td class="num"><strong>${escapeHtml(subject.missedLessons)}</strong></td>
            <td colspan="6"><strong>${escapeHtml(
              subject.absencePct.toLocaleString("pt-BR", { maximumFractionDigits: 1 })
            )}%</strong> da carga da UC</td>
          </tr>
        </tbody>
      </table>

      <p class="text">
        O aluno está sendo orientado a manter sua frequência diária, evitando desta forma a perda na
        sequência das atividades escolares. Caso o aluno ultrapasse o limite de ausências permitidas no
        semestre, sem justificativa legal, estará reprovado por faltas, conforme Regimento Escolar.
      </p>

      <div class="signatures">
        ${signedBlock("Docente", "docente", signatures)}
        ${signedBlock("Coordenação", "coordenador", signatures)}
        ${signedBlock("Aluno(a)", "aluno", signatures)}
        ${signedBlock("Analista de Qualidade de Vida", null, signatures)}
      </div>
      ${footerHtml(doc.report_type, snapshot)}
    </div>
  `;
}

function acompanhamentoHtml(doc: ReportDocument): string {
  const { snapshot, content, signatures } = doc;
  const subjects = snapshot.subjects;

  const allDays: string[] = [];
  subjects.forEach((subject) => {
    subject.missedDays.forEach((day) => {
      if (!allDays.includes(day.date)) allDays.push(day.date);
    });
  });

  const maxPct = subjects.reduce((acc, subject) => Math.max(acc, Number(subject.absencePct) || 0), 0);
  const maxLabel = maxPct.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  const daysText =
    allDays.length > 0
      ? `se ausentou nos dias ${allDays.slice(0, -1).join(", ")}${
          allDays.length > 1 ? " e " : ""
        }${allDays[allDays.length - 1]}`
      : "teve ausências registradas no período";

  const subjectRows = subjects
    .map(
      (subject) => `
        <tr>
          <td>${escapeHtml(subject.code)} - ${escapeHtml(subject.name)}</td>
          <td class="num">${escapeHtml(subject.referenceLessons)}</td>
          <td class="num">${escapeHtml(subject.missedLessons)}</td>
          <td class="num">${escapeHtml(
            subject.absencePct.toLocaleString("pt-BR", { maximumFractionDigits: 1 })
          )}%</td>
          <td>${escapeHtml(
            subject.missedDays.length
              ? subject.missedDays
                  .map((day) => `${day.date} (${day.missed} aula${day.missed === 1 ? "" : "s"})`)
                  .join(", ")
              : "—"
          )}</td>
        </tr>
      `
    )
    .join("");

  const measure = (value: "orientacao" | "advertencia" | "suspensao") =>
    content.medida === value ? "( X )" : "(   )";
  const dias =
    content.medida === "suspensao" && content.diasSuspensao
      ? `${content.diasSuspensao} dia${content.diasSuspensao === 1 ? "" : "s"}`
      : "____ dias";

  return `
    <div class="sheet">
      ${headerHtml(snapshot)}
      <h1>${escapeHtml(snapshot.title)}</h1>

      <table class="fields">
        <tr>
          <th>Aluno(a)</th>
          <td colspan="3">${escapeHtml(snapshot.studentName)}</td>
          <th>Turma</th>
          <td>${escapeHtml(snapshot.className)}</td>
        </tr>
        <tr>
          <th>Unidade Curricular</th>
          <td colspan="3">${escapeHtml(subjects.map((subject) => subject.code).join(" e "))}</td>
          <th>Data</th>
          <td>${escapeHtml(formatDateTime(snapshot.generatedAt))}</td>
        </tr>
      </table>

      <p class="alert-title">Baixa assiduidade</p>
      <p class="text">
        O(A) aluno(a) citado(a) acima ${escapeHtml(daysText)} totalizando
        <strong>${escapeHtml(maxLabel)}%</strong> nas matérias acima.
      </p>

      <table class="grid">
        <thead>
          <tr>
            <th>Unidade Curricular</th>
            <th class="num">Total de Aulas</th>
            <th class="num">Faltas</th>
            <th class="num">%</th>
            <th>Dias de falta</th>
          </tr>
        </thead>
        <tbody>${subjectRows}</tbody>
      </table>

      <div class="box">
        <strong>Relato do problema identificado ou ocorrido:</strong>
        <p>${escapeHtml(content.relato ?? "")}</p>
      </div>
      <div class="box">
        <strong>Ação Pedagógica:</strong>
        <p>${escapeHtml(content.acaoPedagogica ?? "")}</p>
      </div>

      <p class="measures">
        ${measure("orientacao")} Orientação &nbsp;&nbsp;
        ${measure("advertencia")} Advertência &nbsp;&nbsp;
        ${measure("suspensao")} Suspensão ${escapeHtml(dias)}
        ${content.medida ? ` &nbsp;&nbsp; <em>${escapeHtml(measureLabel(content.medida))}</em>` : ""}
      </p>

      <div class="signatures">
        ${signedBlock("Aluno(a)", "aluno", signatures)}
        ${signedBlock("Responsável legal (quando for o caso)", null, signatures)}
        ${signedBlock("Docente / Responsável pelo registro", "docente", signatures)}
        ${signedBlock("Coordenação", "coordenador", signatures)}
        ${signedBlock("Analista de Qualidade de Vida", null, signatures)}
      </div>
      ${footerHtml(doc.report_type, snapshot)}
    </div>
  `;
}

export function buildReportHtml(doc: ReportDocument): string {
  const body =
    doc.report_type === "controle_frequencia"
      ? controleFrequenciaHtml(doc)
      : acompanhamentoHtml(doc);

  return `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(doc.snapshot.title)}</title>
    <style>${BASE_CSS}</style>
  </head>
  <body>${body}</body>
</html>`;
}

export function reportDocumentFromRow(report: AttendanceReport): ReportDocument {
  return {
    report_type: report.report_type,
    snapshot: report.snapshot,
    content: report.content,
    signatures: report.report_signatures ?? [],
    status: report.status,
  };
}

/** Abre o relatório em uma janela isolada e dispara a impressão/PDF do navegador. */
export function printReport(doc: ReportDocument): boolean {
  const win = window.open("", "_blank", "width=1180,height=820");
  if (!win) return false;
  win.document.open();
  win.document.write(buildReportHtml(doc));
  win.document.close();
  win.focus();
  window.setTimeout(() => {
    try {
      win.print();
    } catch {
      // O usuário ainda pode usar Ctrl+P na janela aberta.
    }
  }, 350);
  return true;
}
