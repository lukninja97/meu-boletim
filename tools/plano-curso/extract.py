#!/usr/bin/env python3
"""Extrai unidades curriculares e capacidades do PDF do Plano de Curso.

Gera o JSON que a RPC `import_course_plan` espera (ver
`docs/importar-plano-de-curso.md`). O parser lê apenas a coluna das capacidades
(esquerda) e ignora objetivo, conhecimentos, recomendações e referências.

Uso:
    py tools/plano-curso/extract.py "<plano.pdf>" -o plano.json
    py tools/plano-curso/extract.py "<plano.pdf>" --grade tools/plano-curso/grade-dev.json
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import unicodedata
from pathlib import Path

import pdfplumber

SPLIT_X = 299.0
MARGIN_LEFT = 60.0
FOOTER = 45.0

UC_LINE = re.compile(
    r"UNIDADE\s+CURRICULAR:\s*(?P<name>.+?)\s*[-\u2013\u2014]\s*"
    r"(?P<hours>[\d.]+)\s*(?:h|horas)\s*$",
    re.IGNORECASE,
)
MODULE_LINE = re.compile(r"^\s*(M[ÓO]DULO\s+.+?)\s*$", re.IGNORECASE)

CAP_BASICA = re.compile(r"^Capacidades\s+B[áa]sicas", re.IGNORECASE)
CAP_TECNICA = re.compile(r"^Capacidades\s+T[ée]cnicas", re.IGNORECASE)
CAP_SOCIO = re.compile(r"^Capacidades\s+Socioemocionais", re.IGNORECASE)
SECTION_END = re.compile(
    r"^(Recomenda[çc][õo]es\s+Metodol[óo]gicas"
    r"|Ambiente\s+Pedag[óo]gico"
    r"|Refer[êe]ncias\b"
    r"|Objetivo\s*:"
    r"|Compet[êe]ncias\b"
    r"|P[áa]gina\s+\d)",
    re.IGNORECASE,
)
ITEM = re.compile(r"^(\d+)\.\s+(\S.*)$")
PAGE_FOOTER = re.compile(r"^P[áa]gina\s+\d+\s+de\s+\d+$", re.IGNORECASE)


def normalize(text: str) -> str:
    """Caixa alta sem acento, só letras/dígitos, para casar nomes."""
    text = unicodedata.normalize("NFKD", text or "")
    text = "".join(c for c in text if not unicodedata.combining(c))
    text = re.sub(r"[^A-Za-z0-9]+", " ", text)
    return re.sub(r"\s+", " ", text).strip().upper()


def clean(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").replace("\n", " ")).strip()


def column_split(page) -> float:
    """x da coluna de conhecimentos (reta vertical da tabela).

    O divisor varia de página para página (≈305–333pt); usar um valor fixo
    cortava palavras no meio em algumas unidades.
    """
    rules = [
        rect
        for rect in page.rects
        if 240 < rect["x0"] < 400
        and rect["width"] < 4
        and (rect["bottom"] - rect["top"]) > 80
    ]
    if rules:
        widest = max(rules, key=lambda rect: rect["bottom"] - rect["top"])
        return widest["x0"] - 1
    return SPLIT_X


def uc_header(page, y: float) -> tuple[str | None, float | None, str | None]:
    """Lê nome, carga e módulo do cabeçalho que começa nessa linha."""
    text = page.crop((20, max(0, y - 26), page.width - 20, y + 24)).extract_text() or ""
    name = hours = module = None
    for line in text.splitlines():
        line = line.strip()
        match = UC_LINE.search(line)
        if match:
            name = clean(match.group("name"))
            hours = float(match.group("hours").replace(".", ""))
            continue
        mod = MODULE_LINE.match(line)
        if mod and "UNIDADE" not in line.upper():
            module = clean(mod.group(1))
    return name, hours, module


def new_unit(name: str, hours: float | None, module: str | None) -> dict:
    return {
        "name": name,
        "hours": hours,
        "module": module,
        "capacities": [],
        "section": None,
        "current": None,
    }


def parse_capacities(lines: list[str], unit: dict) -> None:
    for line in lines:
        line = line.strip()
        if not line:
            continue

        if CAP_BASICA.match(line):
            unit["section"], unit["current"] = "basica", None
            continue
        if CAP_TECNICA.match(line):
            unit["section"], unit["current"] = "tecnica", None
            continue
        if CAP_SOCIO.match(line):
            unit["section"], unit["current"] = "socioemocional", None
            continue
        if SECTION_END.match(line):
            unit["section"], unit["current"] = None, None
            continue

        if unit["section"] is None:
            continue

        match = ITEM.match(line)
        if match:
            item = {"number": int(match.group(1)), "text": match.group(2).strip()}
            unit["capacities"].append((unit["section"], item))
            unit["current"] = item
        elif unit["current"] is not None:
            unit["current"]["text"] = f'{unit["current"]["text"]} {line}'.strip()


def extract(pdf_path: Path) -> list[dict]:
    units: list[dict] = []
    by_key: dict[str, dict] = {}

    with pdfplumber.open(str(pdf_path)) as pdf:
        for page in pdf.pages:
            words = page.extract_words()
            starts = sorted(
                word["top"] for word in words if word["text"].upper() == "CURRICULAR:"
            )
            if not starts:
                continue
            split_x = column_split(page)

            # Uma página pode conter o fim de uma UC e o começo de outra
            # (ex.: p. 48, Linguagem de Marcação + Programação Back-End).
            for index, y in enumerate(starts):
                region_start = max(0.0, y - 26)
                region_end = (
                    max(0.0, starts[index + 1] - 26)
                    if index + 1 < len(starts)
                    else page.height - FOOTER
                )
                if region_end <= region_start:
                    continue

                name, hours, module = uc_header(page, y)
                if not name:
                    continue

                key = normalize(name)
                unit = by_key.get(key)
                if unit is None:
                    unit = new_unit(name, hours, module)
                    by_key[key] = unit
                    units.append(unit)
                else:
                    unit["hours"] = unit["hours"] or hours
                    unit["module"] = unit["module"] or module

                # O conteúdo começa abaixo do cabeçalho (módulo + unidade):
                # sem isso, o cabeçalho da página seguinte é colado na última
                # capacidade da página anterior.
                text = page.crop(
                    (MARGIN_LEFT, y + 24, split_x, region_end)
                ).extract_text() or ""
                lines = [
                    line for line in text.splitlines() if not PAGE_FOOTER.match(line.strip())
                ]
                parse_capacities(lines, unit)

    for unit in units:
        counters: dict[str, int] = {}
        expected: dict[str, int] = {}
        capacities = []
        unit_warnings: list[str] = []
        for kind, item in unit["capacities"]:
            counters[kind] = counters.get(kind, 0) + 1
            expected[kind] = expected.get(kind, 0) + 1
            if item["number"] != expected[kind]:
                unit_warnings.append(
                    f'{unit["name"]}: {kind} esperava o item {expected[kind]} '
                    f'e veio o {item["number"]}.'
                )
                expected[kind] = item["number"]
            capacities.append(
                {"kind": kind, "position": counters[kind], "description": clean(item["text"])}
            )
        unit["capacities"] = [c for c in capacities if c["description"]]
        unit["warnings"] = unit_warnings
        unit.pop("section", None)
        unit.pop("current", None)

    return units


def load_grade(path: Path | None) -> dict:
    if path is None:
        return {}
    return json.loads(path.read_text(encoding="utf-8"))


def attach_targets(units: list[dict], grade: dict) -> tuple[list[dict], list[str]]:
    warnings: list[str] = []
    mapping = {
        normalize(entry["match"]): entry.get("targets", [])
        for entry in grade.get("units", [])
    }
    used: set[str] = set()

    for unit in units:
        key = normalize(unit["name"])
        targets = mapping.get(key)
        if targets is None:
            warnings.append(f'{unit["name"]}: unidade sem correspondência na grade.')
            targets = []
        used.add(key)
        unit["targets"] = targets

    for key in mapping:
        if key not in used:
            warnings.append(f"Grade tem unidade que não veio do PDF: {key}.")
    return units, warnings


def build_payload(units: list[dict], grade: dict) -> dict:
    clean_units = [
        {k: unit[k] for k in ("name", "hours", "module", "targets", "capacities")}
        for unit in units
    ]
    payload: dict = {"course": grade.get("course", {}), "ucs": clean_units}
    return payload


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf", type=Path, help="PDF do plano de curso")
    parser.add_argument("-o", "--output", type=Path, help="JSON de saída (padrão: stdout)")
    parser.add_argument(
        "--grade",
        type=Path,
        default=Path(__file__).with_name("grade-dev.json"),
        help="Mapa de UCs -> matérias/semestres (padrão: grade-dev.json ao lado)",
    )
    parser.add_argument(
        "--no-grade",
        action="store_true",
        help="Não cruza com a grade (gera targets vazios)",
    )
    args = parser.parse_args()

    if not args.pdf.exists():
        print(f"PDF não encontrado: {args.pdf}", file=sys.stderr)
        return 1

    grade = {} if args.no_grade else load_grade(args.grade)
    units = extract(args.pdf)
    units, warnings = attach_targets(units, grade)
    payload = build_payload(units, grade)

    text = json.dumps(payload, ensure_ascii=False, indent=2)
    if args.output:
        args.output.write_text(text, encoding="utf-8")
    else:
        print(text)

    total_hours = sum(u["hours"] or 0 for u in units)
    total_caps = sum(len(u["capacities"]) for u in units)
    socio = sum(
        1 for u in units for c in u["capacities"] if c["kind"] == "socioemocional"
    )
    print(f"UCs: {len(units)}", file=sys.stderr)
    print(f"capacidades: {total_caps} (socioemocionais: {socio})", file=sys.stderr)
    print(f"horas: {total_hours:g}", file=sys.stderr)
    for unit in units:
        targets = ", ".join(
            f'{t["code"]}:{t["semester"]}º/{t.get("hours", "?")}h'
            for t in unit["targets"]
        )
        print(
            f'  {unit["name"][:44]:46} {str(unit["hours"]):>5}h  '
            f'cap:{len(unit["capacities"]):>3}  {targets}',
            file=sys.stderr,
        )
    for warning in warnings:
        print(f"AVISO: {warning}", file=sys.stderr)
    for unit in units:
        for warning in unit.get("warnings", []):
            print(f"AVISO: {warning}", file=sys.stderr)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
