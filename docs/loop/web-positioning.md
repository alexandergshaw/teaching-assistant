# Web positioning and layout

Use this checklist for changes that affect the position, size, reading order,
scrolling, or stacking of elements users interact with. A shared layout change
includes its consumers, browser states, and breakpoints in the affected set.
Repository rules choose the supported components and layout primitives.

## Choose the layout in design

| Need | Preferred approach |
|---|---|
| Reading flow and data | Keep headings, prose, and controls in meaningful HTML order. Use native table markup for tabular data. |
| In-flow alignment | Use CSS Grid for app-owned placement under this repository's Grid rule. Define the tracks that users need aligned and match their minimums to the content they hold. Use gaps and shared spacing tokens. |
| A component changes with the space it has | Start with intrinsic sizing and wrapping. Use a container query when the component's own width controls the arrangement. Use viewport queries when the page layout changes. |
| Scroll-pinned controls | Use sticky positioning when the element should stay in flow and pin within a scroll region. Identify that region and the inset. Check clipping, stacking, short viewports and focus visibility. |
| Dialogs, menus and anchored popups | Reuse the native element or the project's accessible component. Keep its focus, dismissal and anchor behavior. Check placement near viewport edges, scroll behavior and interaction with other layers. |
| Coordinates tied to media, canvases or a drag interaction | Use the media surface's coordinate system or a named containing block. Keep ordinary content in flow and document how the overlay resizes with its reference surface. |

CSS Grid supports shared two-dimensional tracks. Flexbox is appropriate for
single-axis distribution, including line wrapping where each line sizes
independently, when project policy permits it. The choice of layout primitive
is separate from how a sticky control, dialog, or overlay attaches to its
reference. [CSS Grid](https://www.w3.org/TR/css-grid/), [CSS Flexbox](https://www.w3.org/TR/css-flexbox/), [CSS Positioned Layout](https://www.w3.org/TR/css-position-3/).

## Plan and test alignment

Give paragraphs, headings, field labels, instructions, list items, empty states and multiline actions a common reading edge. In English this is the left edge. Use logical `text-align: start` and align grid children or their parent tracks to the same inline edge so a centered wrapper cannot undo the intent. Keep related labels and values on a common baseline. Logical start follows the document direction in right-to-left scripts. [USWDS typography](https://designsystem.digital.gov/components/typography/) · [CSS text alignment](https://developer.mozilla.org/en-US/docs/Web/CSS/text-align)

Choose alignment by content. End-align comparable quantities and their headers, using tabular digits. Identifiers and phone numbers are read as text. Center icons within their targets, compact badges, media previews and short control labels when appropriate. An intentionally centered dialog or reading column can still contain start-aligned text. Preserve authored caption and slide layouts. [USWDS data tables](https://designsystem.digital.gov/components/table/)

In the plan, identify the shared reading edges and any exceptions. In verification, compare real computed alignment and rendered edges at desktop and narrow widths, wrap long translations and labels, and exercise an RTL direction. Check full-width controls, nested tables, empty/loading states and keyboard focus. Record the affected views, measured offsets and gaps in coverage.

During planning, identify the items a user reads together or compares. Mark their intended shared edges on a representative screen. A heading, filter bar and results region can share a leading edge. A disclosure or child record can use a deliberate inset. Assign each inset to one container, then check nested consumers so their padding does not accumulate. Use existing spacing tokens for the vertical gaps within and between groups. [IBM Carbon grid and key lines](https://carbondesignsystem.com/elements/2x-grid/overview/) · [GOV.UK responsive layout](https://design-system.service.gov.uk/styles/layout/)

For each row, specify what should line up horizontally. Use a text baseline for adjacent labels of different sizes, a common control edge for adjacent fields, and a top edge for multiline content that people compare. Let labels, hints and errors wrap and increase the row height. For data, align headers and values to the same column tracks and align comparable numbers at the trailing edge. Independent nested grids can resolve content-sized tracks differently. Use a native table, shared track sizes, or a subgrid where the children need the parent's tracks. [CSS baseline alignment](https://www.w3.org/TR/css-align-3/#baseline-alignment) · [MDN subgrid](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Grid_layout/Subgrid) · [GOV.UK tables](https://design-system.service.gov.uk/components/table/)

During test design, name the element pairs, intended edge or baseline, responsive transition and expected observation. During verification, open the populated workflow and compare the rendered bounds of intended peers. Use a screenshot guide or text-baseline probe for typography because equal box tops can conceal different baselines. Repeat with long content, validation feedback, and a narrow viewport equivalent to 320 CSS pixels. After wrapping, compare peers on the same new row and verify that focus and reading order still follow the task. Record the viewport, observed offsets, intentional exceptions and any inaccessible controls. [WCAG reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html)

## Apply the CSS box model

- Use the app's `border-box` convention for sized app-owned elements. Check
  the computed `box-sizing` where the component renders, including portal
  content, native controls, and pseudo-elements that affect layout. A rule
  scoped to an in-flow wrapper may miss those boxes. Keep intentional
  exceptions local and record which edge the component or measurement needs.
  [CSS box edges](https://www.w3.org/TR/css-box-3/#box-model) ·
  [CSS `box-sizing`](https://www.w3.org/TR/css-sizing-3/#box-sizing).
- Budget space in both axes. A declared length or percentage with `border-box`
  includes padding and border. With `content-box`, add them to the declared
  size. Margins and layout gaps consume space outside the border box in either
  case. Check the resolved dimensions against the containing block, especially
  for full-width children, scroll regions, and overlays with viewport insets.
  [Box model](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Box_model/Introduction).
- Check intrinsic minimums and maximums with representative content, including
  unbroken strings, enlarged labels and replaced elements such as images.
  Set deliberate wrapping, shrinkable tracks or items, and media size limits
  where the content calls for them. Keep intentional scrolling or truncation
  local, and verify that essential content and actions remain reachable.
  [Intrinsic size constraints](https://www.w3.org/TR/css-sizing-3/#intrinsic-size-constraints) ·
  [CSS overflow](https://www.w3.org/TR/css-overflow-3/#overflow-concepts).

## Implement the constraints

- Keep source order meaningful across breakpoints. Avoid visual placement or
  dense packing that makes reading or keyboard traversal jump unexpectedly.
  Give elements logical sizing and insets such as `min-inline-size` and
  `inset-block-start` where direction should follow the writing mode.
  [Grid placement and source order](https://www.w3.org/TR/css-grid/#order-accessibility), [CSS logical properties](https://www.w3.org/TR/css-logical-1/).
- Give growing content a track that can shrink, such as `minmax(0, 1fr)`
  when overflow or wrapping is handled within the track. Check the child's
  own minimum and long content too. Put narrow layouts first and introduce a
  breakpoint where the content actually needs it. Keep a usable fallback
  where browser support for an enhancement is outside the project's baseline.
  [Grid automatic minimum sizing](https://www.w3.org/TR/css-grid/#min-size-auto), [Container queries](https://www.w3.org/TR/css-conditional-5/#container-queries).
- Give each bounded scroll region deliberate size and overflow. Make the
  actual scrolling content the flexible track and keep required actions
  reachable as content grows, shrinks, or appears conditionally. Keep genuinely
  two-dimensional content scrollable within a region that fits the page.
  [Understanding WCAG reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html).
- Keep a consistent layer order with existing tokens and inspect the
  containing block and clipping ancestors when an overlay is misplaced.
  Maintain modal focus entry, navigation, dismissal and return. Use the
  existing anchoring mechanism or confirm browser support and provide a
  usable fallback before adopting CSS Anchor Positioning.
  [CSS Positioned Layout](https://www.w3.org/TR/css-position-3/), [HTML dialog](https://html.spec.whatwg.org/multipage/interactive-elements.html#the-dialog-element), [APG modal dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/), [CSS Anchor Positioning working draft](https://www.w3.org/TR/css-anchor-position-1/).
- Reserve space for delayed media and dependable placeholders, especially
  above active controls. Use CSS sizing and queries for ordinary reflow. When
  an interaction needs measurements, group layout reads before writes and
  measure any suspected repeated reflow in the browser.
  [Optimize layout shift](https://web.dev/articles/optimize-cls), [Avoid layout thrashing](https://web.dev/articles/avoid-large-complex-layouts-and-layout-thrashing).

## Verify in the browser

Plan the affected routes, shared components, states, engine coverage, and
evidence before editing. A reviewer exercises the integrated candidate with
representative production-sized content.

| Case | What to check |
|---|---|
| Reflow | Test a wide viewport, 320 CSS pixels for vertically scrolling content (or equivalent zoom), and just below and above each relevant breakpoint. For an interface designed to scroll horizontally, use 256 CSS pixels of viewport height for the corresponding check. Ordinary content and controls stay reachable without two-dimensional page scrolling. |
| Box sizing and overflow | At normal size, browser zoom, and a narrow viewport, inspect the computed `box-sizing`, content, padding, borders and margins on affected elements and open portals. Compare the rendered bounds with the available space. Check the page and intended scroll regions for unintended scroll, clipping, overlap, or unreachable content and actions, including where overflow is hidden or clipped. Exercise each intentional exception in place. |
| Text enlargement | Exercise text at 200% using a supported browser sizing mechanism. Check labels and actions for clipping and loss of functionality. [Resize text](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html). |
| Variable content | Exercise empty, loading, error, and populated states where applicable, plus a long label, unbroken value, or wide media. Check overflow, clipping, overlap, and movement of active controls. |
| Reading and focus | Use Tab and Shift+Tab at narrow and wide sizes. The order preserves meaning, the focus indicator is visible, and sticky or fixed content leaves the focused item at least partly visible under WCAG 2.2 AA. |
| Pointer targets | Check adjacent buttons, chips and compact controls. WCAG 2.2 AA calls for a 24 by 24 CSS pixel target or an applicable exception. For the spacing exception, a 24 CSS pixel diameter circle centered on an undersized target must clear other targets and other undersized target circles. [Target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html). |
| Dialogs and anchored controls | Open near a viewport edge and in a scrolled region. Confirm placement, reachable actions, keyboard dismissal, and focus restoration according to the component's contract. |
| Shared change | Record which consumers were exercised and how the selected examples cover different layouts. Inspect each distinct layout contract and record any untested paths or browser constraints. |

Reflow and focus checks are based on [WCAG 2.2](https://www.w3.org/TR/WCAG22/), [focus order](https://www.w3.org/WAI/WCAG22/Understanding/focus-order.html), and [focus visibility under overlays](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html).

Record the revision, route and state, browser and viewport or zoom, action,
and observed outcome. A screenshot can show placement at one state. A
keyboard or scroll claim needs an interaction result. Static checks can
enforce repository conventions. Keep any missing rendered evidence as an
explicit verification gap in the delivery record.
