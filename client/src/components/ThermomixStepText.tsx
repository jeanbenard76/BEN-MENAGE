import type { ReactNode } from 'react';

/**
 * Highlights Thermomix cooking tokens (e.g. "15 min / 100°C / Sens inverse / Vit. 1", "Varoma", "Mode Pétrin")
 * as clean emerald pill chips inside step text.
 */
const THERMOMIX_CHUNK_RE =
  /(\d+\s*(?:sec|min|h)\s*(?:\/\s*(?:\d+\s*°C|Varoma|Sens inverse|Mode [^\s.,;]+|Vit\.?\s*(?:mijotage|cuillère|\d+(?:\s*(?:à|-)\s*\d+)?)|Vitesse\s*(?:mijotage|cuillère|\d+(?:\s*(?:à|-)\s*\d+)?)|Turbo))+|\bVaroma\b|\bSens inverse\b|\bMode Pétrin\b|\bVit\.?\s*(?:mijotage|cuillère|\d+(?:\s*(?:à|-)\s*\d+)?)\b|\b\d{2,3}\s*°C\b)/gi;

export function ThermomixStepText({
  text,
  highlight = true,
}: {
  text: string;
  highlight?: boolean;
}) {
  if (!highlight) return <>{text}</>;

  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  const re = new RegExp(THERMOMIX_CHUNK_RE.source, 'gi');

  while ((match = re.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    parts.push(
      <span
        key={`${match.index}-${match[0]}`}
        className="inline-flex items-center px-2 py-0.5 mx-0.5 rounded-md bg-[#E6F4EC] border border-[#BFE0CD] text-[#1E593D] font-bold text-xs align-baseline"
      >
        {match[0]}
      </span>
    );
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return <>{parts.length > 0 ? parts : text}</>;
}
