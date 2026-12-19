import { ThemeId } from '../types/curriculum';

export interface ThemeOptionMeta {
  id: ThemeId;
  label: string;
  shortLabel: string;
  description: string;
  category: 'classic' | 'vibrant';
  swatches: {
    paper: string;
    wood: string;
    ink: string;
    accent: string;
    secondary: string;
  };
}

export const THEME_OPTIONS: ThemeOptionMeta[] = [
  {
    id: 'montessori-wood',
    label: 'Montessori Wood',
    shortLabel: 'Wood',
    description: 'Warm cotton paper, birch trays, and cedar accents.',
    category: 'classic',
    swatches: {
      paper: '#FDF8EE',
      wood: '#EFE9DC',
      ink: '#2B241D',
      accent: '#C86D3B',
      secondary: '#3E7B5E',
    },
  },
  {
    id: 'meadow-sky',
    label: 'Meadow Sky',
    shortLabel: 'Meadow',
    description: 'Morning sky-linen sheets with botanical sage trays.',
    category: 'classic',
    swatches: {
      paper: '#F6FBFD',
      wood: '#E2EEF2',
      ink: '#182C35',
      accent: '#2D805B',
      secondary: '#266494',
    },
  },
  {
    id: 'low-glare-night',
    label: 'Low-Glare Night',
    shortLabel: 'Night',
    description: 'Soft charcoal slate for calm evening practice.',
    category: 'classic',
    swatches: {
      paper: '#1C2128',
      wood: '#282F38',
      ink: '#F0ECE3',
      accent: '#D98A5C',
      secondary: '#5FB689',
    },
  },
  {
    id: 'high-contrast',
    label: 'High Contrast',
    shortLabel: 'Contrast',
    description: 'Crisp white sheets with bold ink for maximum clarity.',
    category: 'classic',
    swatches: {
      paper: '#FFFFFF',
      wood: '#F2F4F7',
      ink: '#000000',
      accent: '#0044CC',
      secondary: '#006B3C',
    },
  },
  {
    id: 'sunny-mango',
    label: 'Mango Sun',
    shortLabel: 'Mango',
    description: 'Bright marigold citrus paper with tangerine and leafy green.',
    category: 'vibrant',
    swatches: {
      paper: '#FFFDF5',
      wood: '#FDECC2',
      ink: '#3A2309',
      accent: '#E05800',
      secondary: '#178A4E',
    },
  },
  {
    id: 'berry-blossom',
    label: 'Berry Pop',
    shortLabel: 'Berry',
    description: 'Joyful raspberry blossom cards with royal violet and mint.',
    category: 'vibrant',
    swatches: {
      paper: '#FFF9FC',
      wood: '#FCE1EE',
      ink: '#361326',
      accent: '#D42868',
      secondary: '#6B3AE8',
    },
  },
  {
    id: 'ocean-reef',
    label: 'Ocean Reef',
    shortLabel: 'Ocean',
    description: 'Sunlit seafoam lagoon with coral reef orange and azure.',
    category: 'vibrant',
    swatches: {
      paper: '#F5FDFF',
      wood: '#D6F1F7',
      ink: '#0C2B3D',
      accent: '#E04F26',
      secondary: '#0077B6',
    },
  },
  {
    id: 'emerald-jungle',
    label: 'Jungle Pop',
    shortLabel: 'Jungle',
    description: 'Crisp pistachio mint trays with tropical emerald and gold.',
    category: 'vibrant',
    swatches: {
      paper: '#F7FFF8',
      wood: '#D9F5DF',
      ink: '#122E1A',
      accent: '#158844',
      secondary: '#D97706',
    },
  },
  {
    id: 'aurora-arcade',
    label: 'Starlight Neon',
    shortLabel: 'Aurora',
    description: 'Deep cosmic indigo night glowing with electric coral and cyan.',
    category: 'vibrant',
    swatches: {
      paper: '#171535',
      wood: '#231F4E',
      ink: '#F6F4FF',
      accent: '#FF4785',
      secondary: '#00C2A8',
    },
  },
];

export interface CanvasThemePalette {
  canvasPaper: string;
  canvasGrid: string;
  guideStroke: string;
  guideText: string;
  guideTextRgb: string;
  inkActive: string;
  inkCompleted: string;
  traceStart: string;
  traceEnd: string;
  nuqtaAccent: string;
  surfacePaper: string;
  surfaceWood: string;
  borderStrong: string;
  textSecondary: string;
}

export function applyThemeAttribute(themeId: ThemeId): void {
  document.documentElement.dataset.theme = themeId;
}

export function readCanvasThemePalette(target: Element): CanvasThemePalette {
  const styles = getComputedStyle(target);
  const token = (name: string, fallback: string) =>
    styles.getPropertyValue(name).trim() || fallback;

  return {
    canvasPaper: token('--canvas-paper', '#FDF8EE'),
    canvasGrid: token('--canvas-grid', 'rgba(138, 109, 76, 0.16)'),
    guideStroke: token('--guide-stroke', '#3F6C99'),
    guideText: token('--guide-text', 'rgba(44, 33, 24, 0.24)'),
    guideTextRgb: token('--guide-text-rgb', '43, 36, 29'),
    inkActive: token('--ink-active', '#1F4E78'),
    inkCompleted: token('--ink-completed', '#2E6F40'),
    traceStart: token('--trace-start', '#C86D3B'),
    traceEnd: token('--trace-end', '#2E6F40'),
    nuqtaAccent: token('--nuqta-accent', '#B83B2A'),
    surfacePaper: token('--surface-paper', '#FBF9F5'),
    surfaceWood: token('--surface-wood', '#EFE9DC'),
    borderStrong: token('--border-strong', '#C9BDAA'),
    textSecondary: token('--text-secondary', '#6E6256'),
  };
}

export function attachCanvasThemeSync(
  canvas: HTMLCanvasElement,
  redraw: (palette: CanvasThemePalette) => void
): () => void {
  const runRedraw = () => redraw(readCanvasThemePalette(canvas));
  runRedraw();

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === 'attributes' && mutation.attributeName === 'data-theme') {
        runRedraw();
        break;
      }
    }
  });

  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });

  return () => observer.disconnect();
}
