import type { CSSProperties } from "react";

interface BoardCoverStyleInput {
  coverId?: string | null;
  coverImageUrl?: string | null;
  seed?: string;
  variant?: "tile" | "hero";
}

export const boardCoverPresets = [
  {
    id: "sunrise",
    label: "Sunrise",
    background:
      "radial-gradient(circle at 20% 20%, rgba(255,255,255,0.35), transparent 22%), linear-gradient(135deg, #f78c6b 0%, #8ad6ff 45%, #00a3bf 100%)"
  },
  {
    id: "nebula",
    label: "Nebula",
    background:
      "radial-gradient(circle at 80% 15%, rgba(255,255,255,0.24), transparent 20%), linear-gradient(135deg, #7c5cff 0%, #d84c8f 55%, #f06f5d 100%)"
  },
  {
    id: "lagoon",
    label: "Lagoon",
    background:
      "radial-gradient(circle at 18% 82%, rgba(255,255,255,0.22), transparent 22%), linear-gradient(135deg, #1450d2 0%, #0ea5e9 55%, #06b6d4 100%)"
  },
  {
    id: "midnight",
    label: "Midnight",
    background:
      "radial-gradient(circle at 82% 18%, rgba(255,255,255,0.24), transparent 20%), linear-gradient(135deg, #0f172a 0%, #1d4ed8 52%, #38bdf8 100%)"
  },
  {
    id: "mint",
    label: "Mint",
    background:
      "radial-gradient(circle at 18% 18%, rgba(255,255,255,0.24), transparent 22%), linear-gradient(135deg, #0f766e 0%, #14b8a6 52%, #7dd3fc 100%)"
  },
  {
    id: "ember",
    label: "Ember",
    background:
      "radial-gradient(circle at 78% 22%, rgba(255,255,255,0.22), transparent 18%), linear-gradient(135deg, #b91c1c 0%, #f97316 50%, #facc15 100%)"
  }
] as const;

const fallbackBackgrounds = boardCoverPresets.map((preset) => preset.background);

const sanitizeImageUrl = (value: string) => value.replaceAll('"', "%22");

const resolvePresetBackground = (coverId?: string | null) => {
  return boardCoverPresets.find((preset) => preset.id === coverId)?.background ?? null;
};

const resolveFallbackBackground = (seed: string) => {
  const index =
    Array.from(seed).reduce((total, character) => total + character.charCodeAt(0), 0) %
    fallbackBackgrounds.length;

  return fallbackBackgrounds[index];
};

export const getBoardCoverStyle = ({
  coverId,
  coverImageUrl,
  seed = "",
  variant = "tile"
}: BoardCoverStyleInput): CSSProperties => {
  const overlay =
    variant === "hero" ? "var(--board-cover-hero-overlay)" : "var(--board-cover-tile-overlay)";

  if (coverImageUrl) {
    return {
      backgroundImage: `${overlay}, url("${sanitizeImageUrl(coverImageUrl)}")`,
      backgroundSize: "auto, cover",
      backgroundPosition: "center"
    };
  }

  const presetBackground = resolvePresetBackground(coverId) ?? resolveFallbackBackground(seed);

  if (variant === "hero") {
    return {
      backgroundImage: `${overlay}, ${presetBackground}`
    };
  }

  return {
    backgroundImage: presetBackground
  };
};
