# Workspace UI

Shared visual styles for authenticated Admin, Operator, Owner and API Partner workspaces. Each shell opts in with the ui-workspace class. Login, driver screens and the Operator booking counter retain their existing layouts.

The stylesheet standardizes surface colours, spacing, form controls, focus rings, card edges and table density while keeping each panel's brand accent. Panel-specific selectors handle dashboard cards, responsive padding and Partner mobile navigation.

Partner navigation supports a mobile drawer, outside-click dismissal, Escape, focus containment, focus restoration and body-scroll locking. Page selection and switching to desktop close the drawer.

Validation: relevant Admin, Operator and Owner component suites; full Partner suite; four frontend builds; ESLint. Desktop (1440px) and mobile (390px) browser previews used isolated mock API responses, without reading or modifying live records. Preview captures are in .temp/ui-review and are not application fixtures.
