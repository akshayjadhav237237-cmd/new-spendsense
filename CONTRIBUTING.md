# Contributing to SpendSense

Thank you for helping improve SpendSense! All contributions must uphold our two core invariants: **100% offline privacy** and the **Liquid Glass neutral design system**.

## Development Setup

```bash
npm ci
npm run dev
```

To sync web assets to Android Studio / Gradle:

```bash
npm run build
npx cap sync android
cd android && ./gradlew assembleDebug
```

## Non-Negotiable Rules

1. **Zero Network Boundary**: Never add `android.permission.INTERNET`, analytics SDKs, telemetry beacons, or remote HTTP/fetch calls.
2. **Design Tokens Only**: Use CSS design tokens from `src/index.css` and `src/theme/engine.ts` (`var(--bg-glass)`, `var(--text-primary)`, etc.). Never hardcode hex/rgb colors or reintroduce legacy themes/palettes.
3. **Icons & Fonts**: Use `@phosphor-icons/react` (regular weight by default, fill for active) and bundled variable fonts (`Geist` / `Inter`).
4. **No Sensitive Logging**: Never log currency amounts, personal names, phone numbers, or raw SMS text.

## Before Opening a Pull Request

Run all local verification checks:

```bash
npm run typecheck
npm run lint
npm run test:unit
npm run build
```

Keep pull requests focused, explain *why* the change is needed, and attach before/after device screenshots for UI edits.
