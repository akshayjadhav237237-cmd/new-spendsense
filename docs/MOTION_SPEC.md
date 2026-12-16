# SpendSense v2 — Motion & Animation Specification (Wave 3)

## 1. Core Motion Philosophy
SpendSense v2 adheres to a refined, tactile physics model inspired by iOS Liquid Glass and physical spring dynamics:
- **Instant intent, fluid follow-through**: Micro-interactions start instantly (<10ms input lag), while spring dynamics handle deceleration naturally.
- **Physical plausibility**: Interactive elements have mass, damping, and stiffness; they never teleport abruptly nor oscillate unnaturally.
- **Respect for accessibility**: All animations query `prefers-reduced-motion`. When enabled, spatial translations and scale bounces are immediately converted to subtle cross-fades (`opacity` only, 150ms) or rendered statically.

---

## 2. Spring Physics Profiles

All motion springs in `src/core/motion/presets.ts` are categorized into three standardized physical profiles:

| Profile | Stiffness | Damping | Mass | Primary Use Case |
|---|---|---|---|---|
| **Tight (`springTight`)** | `500` | `32` | `0.8` | Checkboxes, chips, segmented controls, haptic slider ticks, filter toggle pills. |
| **Standard (`springStandard`)** | `350` | `28` | `1.0` | Cards entry, bottom nav tab indicator morph, row expands, button presses. |
| **Gentle (`springGentle`)** | `200` | `25` | `1.2` | BottomSheet presentation/dismissal, full-screen dialogs, ambient background blobs. |
| **Bouncy (`springBouncy`)** | `450` | `18` | `0.9` | Celebration badges, streak level-up toast, confetti bursts, achievement icons. |

---

## 3. Duration & Easing Matrix

When non-spring transitions (CSS/Cubic-Bezier) are necessary (e.g., SVG path stroke draws or blur opacity changes):

| Category | Duration | Easing Curve | Use Case |
|---|---|---|---|
| **Micro** | `100ms – 150ms` | `cubic-bezier(0.2, 0.0, 0.2, 1.0)` | Button active press scale (`scale: 0.97`), icon stroke color shift. |
| **Short** | `180ms – 240ms` | `cubic-bezier(0.0, 0.0, 0.2, 1.0)` | Dropdown collapse, tooltip/popover fade, toast dismissal. |
| **Medium** | `300ms – 380ms` | `cubic-bezier(0.16, 1.0, 0.3, 1.0)` | BottomSheet slide-up, dialog scale-in, page tab cross-fade. |
| **Long / Fluid** | `500ms – 800ms` | `cubic-bezier(0.25, 1.0, 0.5, 1.0)` | Number counter interpolation (`0` to `₹X,XXX`), budget gauge fill. |

---

## 4. Stagger & List Motion Rules
1. **First-Mount Stagger Only**:
   - Staggered animations (`staggerChildren: 0.04s`, max 5 items = 200ms window) run strictly on initial screen mount.
   - Subsequent data refetches (e.g. after adding an expense or recording a payment) MUST NOT trigger re-staggering to prevent visual exhaustion.
2. **List Item Swipe & Removal**:
   - Row swipe reveal uses 1:1 finger tracking physics with rubber-banding resistance beyond 80px.
   - Deletion removal executes an exit height collapse (`height: 0`, `opacity: 0`, `marginBottom: 0`) over 250ms with layout stabilization to prevent sibling jumps.

---

## 5. What Animates vs. What NEVER Animates

### ✅ What Animates
- **BottomNav Tab Indicator**: Shared layout pill morphing between tabs (`layoutId="activeTabPill"`).
- **Stat Numbers**: Fluid count-up on initial screen load via `useNumberCounter`.
- **Budget Progress Gauge**: Fluid fluid fill transition from `0%` to target `%` with threshold color shift.
- **BottomSheet Drawers**: Spring-driven drag-to-dismiss with velocity threshold tracking.
- **Ambient Blobs**: Slow, organic floating gradient blobs in the background (`18s – 25s` looping path).
- **Streak & Trophy Glow**: Soft pulsing specular glow on streaks $\ge 7$ days.
- **Receipt Zoom**: Shared layout transition expanding thumbnail card into fullscreen modal viewer.

### ❌ What NEVER Animates
- **Input Text Typing**: Form inputs, search fields, and chat text areas never animate character cursor movement or font scaling.
- **Chart Path Re-draws on Scroll**: Chart lines only draw once on initial render or tab change; scrolling the viewport never retriggers stroke animations.
- **Sibling Cards during Mutation**: Action buttons (e.g., Quick Settle) must complete feedback before unmounting so sibling cards do not bounce abruptly.
- **BottomNav Icons on Scroll**: Bottom navigation remains solidly pinned with zero vertical bobbing or auto-hiding.

---

## 6. Reduced-Motion Fallback Contract
Whenever `window.matchMedia('(prefers-reduced-motion: reduce)').matches` is active or user toggles `reduced_motion` in settings:
- All transforms (`translateY`, `translateX`, `scale`) are zeroed (`0px` or `1.0`).
- Transitions collapse to simple opacity fades (`duration: 0.15s, ease: 'linear'`).
- Ambient background blobs stop moving immediately and render as static gradients.
- Confetti canvas particles are completely disabled.
