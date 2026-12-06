# Login postcard redesign

Presentation-only replacement of accumulated login styles. Cream/blue/peach storybook stage, large two-line wordmark with mascot beside it, postcard storefront below, clear separate white form panel. Mobile compacts stage into 308px while retaining full-width login controls. Staff blue and central green role choices remain distinct. Literal greeting on mascot button click with temporary waving/sparkle classes; button keyboard activation remains native. No sound or automatic navigation. Reduced-motion disables animations/transitions. Existing mascot idle animations limited to two cycles.

No auth/API/schema/business-state changes. All pre-existing authentication and JSON scripts byte-identical; only decorative final script changes. 162 worker tests passed; greeting and timer cleanup tested in isolated DOM stub; inline script compilation and git diff check passed. No actual browser/device visual QA available. Build checked in packaging.
