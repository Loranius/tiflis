# Fluid motion: five signature animations

Approved by the owner in chat, 2026-12-22 («Роби п'ять пунктів»).

**Why:** the portal should feel alive and premium without slowing anyone down mid-shift.

1. **Bottom bar:** the gold wash flows between tabs like a drop, stretching as it moves.
2. **Каса:** after a save, a gold wave rises once through the payout card and the sum rolls to its new value.
3. **Рекорди:** a plaque leans toward the finger and a glare follows it, like a collector card.
4. **Loading:** data develops in place of the grey blocks instead of popping in.
5. **Login:** dark gold flows slowly behind the logo. Owner's exception to the No Loop and no-gradient rules, login screen only.

**Constraints:** everyday actions stay as quick as before. Under «reduce motion» nothing moves. Weak phones get a still login background. No new dependencies; JS stays under the bundle budget (320 kB gzip total, 314 kB before this work).

**Non-goals:** copying the reference sites' paid code; motion on Schedule edits, forms or admin tools.

**Approaches:** (a) buy Scrolltide components: paid, landing-page oriented, not used; (b) GSAP / three.js: over the bundle budget; (c) **chosen:** the existing Motion library, CSS and one small raw WebGL shader.

**Calls made while building:** the wave plays only when the saved day is inside the period on screen; the reveal plays only after a wait of 120 ms or more, so screens opened from memory stay instant; Рекорди keeps its own scroll reveal instead of the loading one.
