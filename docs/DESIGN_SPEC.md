# SpendSense v2.2.0 — Design Specification (Apple iOS 26 Liquid Glass + Minimalism)

> **v2.5 update:** the palette is now deliberately quiet. Backgrounds are neutral (`#F2F2F6` light, `#0A0A0D` dark) with a faint top highlight instead of coloured washes, the accent is a single muted indigo (`oklch(0.48 0.13 277)` light, `oklch(0.80 0.07 277)` dark), and hero cards are graphite. Cards use `.glass-flat`, bars and sheets use `.glass-strong`. The values below are kept for history; `src/theme/engine.ts` is the source of truth.


**Document:** `docs/DESIGN_SPEC.md`  
**Version:** 2.2.0  
**Target Look:** Apple iOS 26 / macOS Tahoe "Liquid Glass" + Calm Neutral Minimalism  

---

## 1. System Vision & Non-Negotiable Rules

SpendSense v2.2.0 replaces all legacy surfaces, presets, and color palettes with a strictly unified, two-mode **Liquid Glass** architecture.

### Non-Negotiable Rules
1. **Two Modes Only**: **Light** and **Dark**. No AMOLED mode, no presets, no multiple palettes.
2. **Single Neutral Hue**: Cool neutral, OKLCH hue 260, chroma $\le 0.006$. Zero warm/cool color clashing.
3. **Single Accent Hue**: Desaturated graphite-blue (`oklch(0.50 0.05 250)` light, `oklch(0.74 0.05 250)` dark). Accent covers $< 5\%$ of pixels per screen.
4. **Muted Semantics**:
   - Expense: `oklch(0.58 0.09 25)`
   - Success: `oklch(0.62 0.07 150)`
   - Warning: `oklch(0.74 0.08 80)`
   - Info: Same as accent (`oklch(0.50 0.05 250)` / `oklch(0.74 0.05 250)`)
5. **No Emojis as UI Icons**: All UI iconography uses Phosphor Icons (`@phosphor-icons/react`) with 1.5px stroke / Regular weight inactive, Fill weight active. Emojis permitted solely in savings goal custom emoji picker.
6. **Geist Sans Variable Typography**: Self-hosted variable font `public/fonts/geist-variable.woff2`, tabular numbers for all financial figures.
7. **Strict 7-Step Type Scale**: Only standardized tokens (Large Title 32/700, Title 22/650, Headline 17/600, Body 16/400, Subhead 15/400, Footnote 13/400, Caption 12/500). Zero arbitrary font size utilities.
8. **Concentric Geometry**: Card radius 24px, inner container radius 16px, interactive control radius 12px. Hairline borders (0.5px equivalent) with diffuse shadows.

---

## 2. Color Token Catalog

### Light Mode
```css
:root, [data-mode="light"] {
  --bg-base: #F5F5F7;
  --bg-grad-end: #ECECF0;
  --bg-glass: rgba(255, 255, 255, 0.68);
  --bg-glass-elevated: rgba(255, 255, 255, 0.82);
  --border-glass: rgba(255, 255, 255, 0.70);
  --border-hairline: rgba(0, 0, 0, 0.06);
  --separator: rgba(0, 0, 0, 0.08);

  --text-primary: #1D1D1F;
  --text-secondary: rgba(29, 29, 31, 0.62);
  --text-tertiary: rgba(29, 29, 31, 0.40);

  --accent: oklch(0.50 0.05 250);
  --accent-subtle: oklch(0.50 0.05 250 / 0.10);
  --accent-foreground: #FFFFFF;

  --semantic-expense: oklch(0.58 0.09 25);
  --semantic-expense-subtle: oklch(0.58 0.09 25 / 0.12);
  --semantic-success: oklch(0.62 0.07 150);
  --semantic-success-subtle: oklch(0.62 0.07 150 / 0.12);
  --semantic-warning: oklch(0.74 0.08 80);
  --semantic-warning-subtle: oklch(0.74 0.08 80 / 0.12);
  --semantic-info: oklch(0.50 0.05 250);
  --semantic-info-subtle: oklch(0.50 0.05 250 / 0.10);

  --blur-amount: 24px;
  --shadow-glass: 0 4px 20px -2px rgba(0, 0, 0, 0.05), 0 1px 3px 0 rgba(0, 0, 0, 0.03);
}
```

### Dark Mode
```css
.dark, [data-mode="dark"] {
  --bg-base: #0B0B0D;
  --bg-grad-end: #151518;
  --bg-glass: rgba(255, 255, 255, 0.07);
  --bg-glass-elevated: rgba(255, 255, 255, 0.12);
  --border-glass: rgba(255, 255, 255, 0.10);
  --border-hairline: rgba(255, 255, 255, 0.06);
  --separator: rgba(255, 255, 255, 0.10);

  --text-primary: rgba(255, 255, 255, 0.92);
  --text-secondary: rgba(255, 255, 255, 0.60);
  --text-tertiary: rgba(255, 255, 255, 0.38);

  --accent: oklch(0.74 0.05 250);
  --accent-subtle: oklch(0.74 0.05 250 / 0.15);
  --accent-foreground: #0B0B0D;

  --semantic-expense: oklch(0.68 0.09 25);
  --semantic-expense-subtle: oklch(0.68 0.09 25 / 0.15);
  --semantic-success: oklch(0.72 0.07 150);
  --semantic-success-subtle: oklch(0.72 0.07 150 / 0.15);
  --semantic-warning: oklch(0.80 0.08 80);
  --semantic-warning-subtle: oklch(0.80 0.08 80 / 0.15);
  --semantic-info: oklch(0.74 0.05 250);
  --semantic-info-subtle: oklch(0.74 0.05 250 / 0.15);

  --blur-amount: 24px;
  --shadow-glass: 0 8px 32px -4px rgba(0, 0, 0, 0.5), 0 2px 8px -1px rgba(0, 0, 0, 0.3);
}
```

---

## 3. Typography Hierarchy (Geist Sans Variable)

| Token Name | Font Size | Font Weight | Line Height | CSS Utility | Usage |
|---|---|---|---|---|---|
| **Large Title** | 32px | 700 (Bold) | 38px | `.type-large-title` | Screen main hero titles (Home, Settings, etc.) |
| **Title** | 22px | 650 (SemiBold) | 28px | `.type-title` | Sheet headers, prominent numbers |
| **Headline** | 17px | 600 (SemiBold) | 22px | `.type-headline` | Section headers, card titles |
| **Body** | 16px | 400 (Regular) | 22px | `.type-body` | Primary list item titles, transaction notes |
| **Subhead** | 15px | 400 (Regular) | 20px | `.type-subhead` | Secondary metadata, modal summaries |
| **Footnote** | 13px | 400 (Regular) | 18px | `.type-footnote` | Timestamps, payment method tags |
| **Caption** | 12px | 500 (Medium) | 16px | `.type-caption` | Category dot badges, pill text |

*Tabular Numerals*: All currency amounts must apply `.font-tabular` (`font-variant-numeric: tabular-nums`).

---

## 4. Iconography Registry (Phosphor Icons)

All icons mapped deterministically via `src/ui/icons.ts`:
- **Navigation (24px)**:
  - Home: `House` (Regular / Fill)
  - Expenses: `Receipt` (Regular / Fill)
  - Lend: `HandCoins` (Regular / Fill)
  - Summary: `ChartPieSlice` (Regular / Fill)
  - AI Chat: `ChatCircleDots` (Regular / Fill)
- **12 Categories (20px)**:
  - Food: `ForkKnife`
  - Transport: `Bus`
  - Study: `BookOpen`
  - Health: `Pill`
  - Shopping: `ShoppingBag`
  - Entertainment: `GameController`
  - Utilities: `Lightning`
  - Rent: `House`
  - Gym: `Barbell`
  - Coffee: `Coffee`
  - Recharge: `DeviceMobile`
  - Other: `DotsThree`
- **Actions & Controls**:
  - Add: `Plus`
  - Close: `X`
  - Settings: `Gear`
  - Search: `MagnifyingGlass`
  - Chevron: `CaretLeft`, `CaretRight`, `CaretDown`, `CaretUp`
  - Check: `Check`, `CheckCircle`
  - Trash: `Trash`
  - Privacy: `Eye`, `EyeSlash`
  - Filter: `Faders`

---

## 5. Spacing, Alignment & Concentric Geometry

- **Grid Base**: 4pt grid (4, 8, 12, 16, 20, 24, 32, 40, 48).
- **Horizontal Screen Padding**: `px-4` (16px).
- **Row Height**: 52px min touch target.
- **Section Gap**: 24px vertical separation.
- **Concentric Radii**:
  - Outer Card: 24px (`rounded-3xl`)
  - Inner Grouped Row / Box: 16px (`rounded-2xl`)
  - Control / Chip / Input: 12px (`rounded-xl`)
- **Alignment Rule**: In all grouped rows and lists, the left edge of the icon tile and the left edge of the title text strictly align vertically. Financial figures align flush to the right with tabular numerals.
