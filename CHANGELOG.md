# Changelog

## [0.3.0](https://github.com/ShotaTanemura/me-stack/compare/v0.2.0...v0.3.0) (2026-12-27)


### Features

* **me-stack:** add review-loop skill ([2eedac7](https://github.com/ShotaTanemura/me-stack/commit/2eedac7f5164fe0c7a5230ec688cb35d84b311ca))
* **me-stack:** add review-loop skill ([98adc7d](https://github.com/ShotaTanemura/me-stack/commit/98adc7dec79d72089ae21ecf4246820c56e57bd6))
* **me-stack:** consume RPC plan approval ([88f2c04](https://github.com/ShotaTanemura/me-stack/commit/88f2c044bbe477d67f002ec873882faa2f113b81))
* **me-stack:** consume RPC plan approval ([36edf66](https://github.com/ShotaTanemura/me-stack/commit/36edf66b5124d7677a24ed0d4ae887fe619ef6ab))

## [0.2.0](https://github.com/ShotaTanemura/me-stack/compare/v0.1.0...v0.2.0) (2026-12-15)


### Features

* add a local smoke for Claude Code and pi behavioral parity ([1d28988](https://github.com/ShotaTanemura/me-stack/commit/1d28988121737090f845c55970a2606ba45f8086))
* add a transcripts reader for Claude Code and pi sessions ([2322a51](https://github.com/ShotaTanemura/me-stack/commit/2322a51771eab3c33a0c248776a6238339bec758))
* add a Vale style for the mechanical unslop rules ([5875aaa](https://github.com/ShotaTanemura/me-stack/commit/5875aaac35a53d0d1ab995150b38dd95710da549))
* add skill lint with a pi parity report ([409a06d](https://github.com/ShotaTanemura/me-stack/commit/409a06d368b58975e5dde0628da1b8d113818538))
* fail lint:skills on a missing pi mechanic with no coverage record ([1a01a59](https://github.com/ShotaTanemura/me-stack/commit/1a01a59199f277a7640efbe4e1707dcd5c94930f))
* fail the build on uncovered pi parity gaps and add a release smoke ([d9977f2](https://github.com/ShotaTanemura/me-stack/commit/d9977f2544064f826b78bbed434c8849a95e7cc5))
* load me-stack on pi through a glue extension ([5878e7f](https://github.com/ShotaTanemura/me-stack/commit/5878e7f049c72e8c809169d8c2746d0c9a18a16f))
* package me-stack for pi with a glue extension ([57ed32e](https://github.com/ShotaTanemura/me-stack/commit/57ed32ee7ca544d3f91e171a1c6875193d3d455c))
* read Claude Code and pi transcripts through one reader ([1293351](https://github.com/ShotaTanemura/me-stack/commit/129335185643645ac686ab0cf903eeb58138f7e0))
* skill lint with a pi parity report (M2) ([595d175](https://github.com/ShotaTanemura/me-stack/commit/595d175aae97bc3aa9cfc64e818091ef26f38594))


### Bug fixes

* close the cwd stream and drop a dead assignment ([ae6fbc6](https://github.com/ShotaTanemura/me-stack/commit/ae6fbc6f0118678683789c0ef38dd0acea642101))
* count the older Task tool as an agent call in the smoke ([85f3499](https://github.com/ShotaTanemura/me-stack/commit/85f3499102671593b928931430069d02cd93ecbc))
* harden the smoke runner and the coverage gate after review ([72c4b9f](https://github.com/ShotaTanemura/me-stack/commit/72c4b9fd374bdbf8894c39601f4657dae3287fc0))
* kill a timed-out run outright and bound the smoke timeout ([e847d16](https://github.com/ShotaTanemura/me-stack/commit/e847d16212cdabf99d0591dd542aec4df08d641d))
* match Claude sessions by project directory as the audit always did ([914c8ac](https://github.com/ShotaTanemura/me-stack/commit/914c8ac8f167ef2621920b223f6a8fa5c11ebe3e))
* name an empty stderr in a failed smoke run ([72d176b](https://github.com/ShotaTanemura/me-stack/commit/72d176b780d07025f14444a7d040b0de7931fd3d))
* require a path-like target for reference definitions and a closing-only fence line ([aee2c9e](https://github.com/ShotaTanemura/me-stack/commit/aee2c9eff7402bf7b3e8568eff708a838dd5ddde))
* require the json updater for the plugin.json entry in the version lint ([af8e453](https://github.com/ShotaTanemura/me-stack/commit/af8e453a2649a925725a5027d30dab00e4738928))
* resolve the transcripts CLI before cd and keep worktree subagent logs ([ca2ef27](https://github.com/ShotaTanemura/me-stack/commit/ca2ef27ddb7f160b13cc7db26dca691729b8b233))
* satisfy strict typecheck and lint in orch and watch-pr ([6b2851e](https://github.com/ShotaTanemura/me-stack/commit/6b2851e73a6acf0b3b80fc937247c21beec14e28))
* skip indented fences and footnotes in link checks, default root to the repo ([e09dd6f](https://github.com/ShotaTanemura/me-stack/commit/e09dd6f2e8a7fb93f0a0466369d984d07a100651))
* skip unreadable sessions and page reflect transcript reads ([b86d85d](https://github.com/ShotaTanemura/me-stack/commit/b86d85d022cce567c2994cdb70e3a9dafd02dfd8))


### Documentation

* correct the Releasing section and skip plugin.json in the prek formatter ([1de47fd](https://github.com/ShotaTanemura/me-stack/commit/1de47fdfde1b04cdf232a9a61949a973882d4e91))
* explain how to use me-stack on pi ([eb9f8eb](https://github.com/ShotaTanemura/me-stack/commit/eb9f8ebc81ec44b817285329d21c63b29f28470c))
* name pi's agent directory for the role config ([c8b107e](https://github.com/ShotaTanemura/me-stack/commit/c8b107ef4c49dbfb95913fde2712d7b92adfc01d))
* name the Windows and double-load gaps on pi ([1999612](https://github.com/ShotaTanemura/me-stack/commit/19996126edad9be223fe7896a0f718e50193877e))
* record model roles in ADR 0003 and the glossary ([bc48c40](https://github.com/ShotaTanemura/me-stack/commit/bc48c40f2c558dbb279ada8c26a0076ddf99a59f))
* remove long dashes and a colon connector from skill prose ([c517929](https://github.com/ShotaTanemura/me-stack/commit/c517929f8175a0fba2e19f7817cc1aa60b72a6ca))
* say why subagent logs skip the cwd check ([23299ac](https://github.com/ShotaTanemura/me-stack/commit/23299ac932018bac2b0aa6ba1bfc318da049922c))
* **why:** give the synthesizer template link a concrete URL ([f01f10b](https://github.com/ShotaTanemura/me-stack/commit/f01f10b93bb236296f4a6f4897e28273efd265b2))
