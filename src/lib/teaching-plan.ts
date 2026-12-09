import { GlobalWorkerOptions, getDocument } from "pdfjs-dist";
import pdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";

GlobalWorkerOptions.workerSrc = pdfWorker;

export interface PlanCriterion {
  number: number;
  description: string;
}

export interface PlanCapability {
  number: number;
  description: string;
  criteria: PlanCriterion[];
}

export interface CapabilityOption {
  id: string;
  kind: string;
  position: number;
  description: string;
}

interface PositionedText {
  str: string;
  x: number;
  y: number;
}

interface Line {
  y: number;
  items: PositionedText[];
}

interface RawCriterion extends PlanCriterion {
  startY: number;
}

interface RawCapability {
  number: number;
  description: string;
  startY: number;
}

const LINE_TOLERANCE = 2.5;
/** Distância vertical aceita entre o início do critério e o rótulo da capacidade. */
const CAPABILITY_TOLERANCE = 20;
const TERMINAL_PUNCTUATION = /[?？!.;:]$/;

const fixSpacing = (parts: string[]) =>
  parts
    .join(" ")
    .replace(/\s+/g, " ")
    .replace(/(\p{L})\s+-\s+(\p{L})/gu, "$1-$2")
    .replace(/\s+([),.;:?!])/g, "$1")
    .replace(/([([{])\s+/g, "$1")
    .trim();

const isPageNumber = (text: string) => /^\d{1,4}$/.test(text);

const HEADER_TEXTS = new Set([
  "instrumento de registro",
  "criterios de avaliacao",
  "resultado",
  "aluno",
  "docente",
  "turma",
  "nome do aluno",
]);

const isHeaderText = (text: string) => {
  const normalized = normalize(text);
  if (!normalized) return true;
  if (HEADER_TEXTS.has(normalized)) return true;
  return /^nome do aluno\b/.test(normalized) || /^turma\b/.test(normalized);
};

const buildLines = (items: PositionedText[]) => {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: Line[] = [];

  sorted.forEach((item) => {
    const line = lines.find((candidate) => Math.abs(candidate.y - item.y) <= LINE_TOLERANCE);
    if (line) line.items.push(item);
    else lines.push({ y: item.y, items: [item] });
  });

  return lines.sort((a, b) => b.y - a.y);
};

const parsePage = (items: PositionedText[], pageWidth: number) => {
  const leftMax = pageWidth * 0.33;
  const rightMax = pageWidth * 0.8;

  const capabilities: RawCapability[] = [];
  const criteria: RawCriterion[] = [];
  let currentCapability: RawCapability | null = null;
  let currentCriterion: RawCriterion | null = null;
  let criterionClosed = true;
  let seenCapability = false;
  let finished = false;

  buildLines(items).forEach((line) => {
    const ordered = [...line.items].sort((a, b) => a.x - b.x);
    const left = fixSpacing(ordered.filter((item) => item.x < leftMax).map((item) => item.str));
    const right = fixSpacing(
      ordered.filter((item) => item.x >= leftMax && item.x < rightMax).map((item) => item.str)
    );

    if (finished) return;

    if (/^legenda\b/.test(normalize(left))) {
      finished = true;
      return;
    }

    if (left && !isPageNumber(left)) {
      const match = left.match(/^(\d{1,3})\s*[.)]\s*(.+)$/);
      if (match) {
        currentCapability = {
          number: Number(match[1]),
          description: match[2].trim(),
          startY: line.y,
        };
        capabilities.push(currentCapability);
        seenCapability = true;
      } else if (currentCapability) {
        currentCapability.description += ` ${left}`;
      }
    }

    // Cabeçalhos e colunas de resultado ficam fora do intervalo direito.
    if (!seenCapability || !right || isPageNumber(right) || isHeaderText(right)) return;

    const numbered = right.match(/^(\d{1,3})\s*[-.)]\s*(.+)$/);
    if (!currentCriterion || numbered || criterionClosed) {
      currentCriterion = {
        number: numbered ? Number(numbered[1]) : 0,
        description: numbered ? numbered[2].trim() : right,
        startY: line.y,
      };
      criteria.push(currentCriterion);
      criterionClosed = false;
    } else {
      currentCriterion.description += ` ${right}`;
    }

    criterionClosed = TERMINAL_PUNCTUATION.test(right) || /[.]$/.test(right);
  });

  const result: PlanCapability[] = capabilities.map((capability) => ({
    number: capability.number,
    description: capability.description.replace(/\s+/g, " ").trim(),
    criteria: [],
  }));

  criteria.forEach((criterion) => {
    let targetIndex = 0;
    capabilities.forEach((capability, index) => {
      if (capability.startY >= criterion.startY - CAPABILITY_TOLERANCE) targetIndex = index;
    });

    const description = criterion.description.replace(/\s+/g, " ").trim();
    if (!description) return;

    result[targetIndex]?.criteria.push({
      number: criterion.number,
      description,
    });
  });

  // Critérios sem numeração no PDF recebem uma ordem apenas para exibição.
  result.forEach((capability) => {
    capability.criteria.forEach((criterion, index) => {
      if (!criterion.number) criterion.number = index + 1;
    });
  });

  return result;
};

/** Lê o PDF do plano de ensino/instrumento de registro e devolve capacidades e critérios. */
export async function parseTeachingPlanPdf(file: File): Promise<PlanCapability[]> {
  const data = new Uint8Array(await file.arrayBuffer());
  const document = await getDocument({ data }).promise;
  const capabilities: PlanCapability[] = [];

  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber);
    const content = await page.getTextContent();
    const pageWidth = page.getViewport({ scale: 1 }).width;

    const items: PositionedText[] = [];
    content.items.forEach((item) => {
      const textItem = item as { str?: string; transform?: number[] };
      if (!textItem.str || !textItem.str.trim() || !textItem.transform) return;
      items.push({ str: textItem.str, x: textItem.transform[4], y: textItem.transform[5] });
    });

    parsePage(items, pageWidth).forEach((capability) => {
      const repeated = capabilities.find(
        (existing) =>
          existing.number === capability.number &&
          normalize(existing.description) === normalize(capability.description)
      );
      if (repeated) {
        repeated.criteria.push(...capability.criteria);
      } else {
        capabilities.push(capability);
      }
    });
  }

  if (!capabilities.length) {
    throw new Error(
      "Não encontrei capacidades neste PDF. Confirme se é o Instrumento de Registro e se o arquivo tem texto selecionável (não uma imagem escaneada)."
    );
  }

  if (!capabilities.some((capability) => capability.criteria.length > 0)) {
    throw new Error(
      "Encontrei as capacidades, mas nenhum critério. Os critérios precisam estar na coluna da direita do Instrumento de Registro."
    );
  }

  return capabilities;
}

const STOP_WORDS = new Set([
  "a",
  "as",
  "o",
  "os",
  "de",
  "da",
  "das",
  "do",
  "dos",
  "e",
  "ou",
  "em",
  "na",
  "nas",
  "no",
  "nos",
  "para",
  "por",
  "com",
  "ao",
  "aos",
  "um",
  "uma",
  "uns",
  "umas",
  "se",
  "que",
  "utilizar",
  "utiliza",
  "desenvolver",
  "demonstrar",
  "aplicar",
  "definir",
  "estabelecer",
  "preparar",
  "publicar",
]);

export const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const tokensOf = (value: string) =>
  new Set(
    normalize(value)
      .split(" ")
      .filter((token) => token.length > 2 && !STOP_WORDS.has(token))
  );

/** Tenta casar a capacidade do PDF com uma capacidade já cadastrada na matéria. */
export function suggestCapabilityId(
  planDescription: string,
  options: CapabilityOption[]
): string | null {
  const planTokens = tokensOf(planDescription);
  if (!planTokens.size) return null;

  let bestId: string | null = null;
  let bestScore = 0;

  options.forEach((option) => {
    const optionTokens = tokensOf(option.description);
    if (!optionTokens.size) return;

    let intersection = 0;
    planTokens.forEach((token) => {
      if (optionTokens.has(token)) intersection += 1;
    });

    const union = planTokens.size + optionTokens.size - intersection;
    const jaccard = intersection / union;
    const containment = intersection / Math.min(planTokens.size, optionTokens.size);
    const score = Math.max(jaccard, containment * 0.9);

    if (score > bestScore) {
      bestScore = score;
      bestId = option.id;
    }
  });

  return bestScore >= 0.5 ? bestId : null;
}
