---
name: specs-leaf-install-packages
user-invocable: true
description: Verifies the LEAF testing framework is installed in a Lens Studio project and installs it if missing, then hands back its installed README and docs. LEAF ships as the single Leaf package; its companions come from the installed package. Use before writing or running LEAF tests.
---
<!--
Copyright 2026 Specs Inc.
SPDX-License-Identifier: Apache-2.0
-->

# Prepare Leaf testing

Invoke [ensure-package-installed](../ensure-package-installed/SKILL.md) for
`Leaf` and follow its **Package documentation handoff**: read the installed
README in full and return it, with the installed version, to the calling
workflow, which follows its `Docs/` links for the topic it needs. Use the
installed README for companions and compatibility. Leaf depends on `InteractionKit`; when
the installer reports a legacy `SpectaclesInteractionKit` or an InteractionKit
below 4.0, or any other incompatible installed version, follow
[specs-package-renames](../specs-package-renames/SKILL.md) and upgrade only with
the user's confirmation through
[update-lens-packages](../update-lens-packages/SKILL.md).

Find the existing scenario index using the installed package's authoring docs.
Report its location, or hand off index creation to
[scenario authoring](../specs-leaf-write-scenarios/SKILL.md).
For test execution, use
[run in Preview](../specs-leaf-run-in-preview/SKILL.md).
Return installed package evidence and index readiness to the calling test
workflow. This preparation step does not run a second search/install procedure.
