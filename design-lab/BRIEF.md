# TARS POS Android UI design laboratory

Base snapshot: 0304771acedabd4d2fee9a4a83166a576d266fd5
Target: native Java programmatic Android views with Material Components 1.13.0, Android minSdk 23 / target 35. iOS SwiftUI files are a read-only design reference.
Keep all functionality, network APIs, payment validations, state, identifiers, notifications and installer behavior intact. No server changes. Do not alter production or autonomous agent branches. Work in this design lab branch only.
Priorities: dashboard, orders, checkout including mixed payment and evidence, Inbox, settings, navigation; smaller-screen alignment, accessibility and touch targets. Use the softer existing iOS palette; hide connection/IP details in the authenticated business view, retain setup/recovery access. Avoid new dependencies unless necessary and justified. Preserve test/real distinction. Return unified diff or full changed files, design tokens, preview instructions and test checklist. No credentials, customer information, real receipts or sessions are provided. Do not claim compilation without verification.
