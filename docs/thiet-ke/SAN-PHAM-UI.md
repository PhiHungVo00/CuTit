# Cu Tít product overview

## Product

Cu Tít helps people learn Vietnamese through a guided, game-like learning journey. Its primary learners are people from other countries of all ages.

## Product surfaces

- **Learning app:** Responsive web and Android app built with Capacitor. The current UI work covers the app routes listed in the supplied route inventory.
- **Landing:** Public Vietnamese/English product site.
- **Administration:** Separate, local web interface for authorized operators; it is not part of the learner app.

## Learning journey

The approved demonstration journey is to enter a learning stage from the path, complete a lesson, see its result, and return to the path with updated progress. The `a và o` introductory lesson with images is the selected lesson for this journey. This describes the target journey, not a claim that the full UI work is complete.

## Product constraints

- Keep interface copy bilingual in Vietnamese and English; keep learning content in Vietnamese.
- Preserve existing application behavior, Gateway/API contracts, accessibility behavior, and MFE ownership boundaries.
- Treat supplied design prototypes as visual references, not production behavior or a pixel-perfect specification. Do not copy their mock learner, friend, call, or administration data/interactions into production.
- Reuse existing shared UI components and design tokens. Build the light theme only for now; dark comes last (see [QUY-TAC-CHU-DU-AN.md](QUY-TAC-CHU-DU-AN.md), which wins over this file).
- Keep typography, control sizing, and action placement consistent between themes; respect reduced-motion preferences.
- Do not add a dependency without a clear technical need.
