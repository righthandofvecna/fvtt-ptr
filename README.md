[![foundry-shield]][foundry-url]
![Discord](https://img.shields.io/discord/748601513835888682?logo=discord&label=Discord&link=https%3A%2F%2Fdiscord.gg%2Fptufvtt)
[![Forks][forks-shield]][forks-url]
[![Stargazers][stars-shield]][stars-url]
[![Issues][issues-shield]][issues-url]
[![All Release Downloads](https://img.shields.io/github/downloads/dylanpiera/Foundry-Pokemon-Tabletop-United-System/total.svg)]()

# PTR System
The Pokemon Tabletop Reunited system for FoundryVTT is a continuation of the Pokemon Tabletop United system, with balance changes, and new content, created with FoundryVTT in mind.

Feel free to open an issue or join our [Discord Server](https://discord.gg/ptrfvtt) for any questions & feedback.

## Contributing Content
To contribute content, please message @dylan.is.super.ok on Discord for contributor access to this repository. You can contribute either directly via Git (with a branch + pull request), or with the Content Sync system in this dev build, which works directly in Foundry.

## How to Install
#### Dev Build (V13 & V14)
If you would like to use this fast-releasing dev build with Content Sync features, import the following manifest into foundry:
```
https://github.com/righthandofvecna/fvtt-ptr/releases/latest/download/system.json
```

#### Release Build (V13 & V14)
If you would like to use the latest stable build, just import the following manifest into foundry: 
```
https://github.com/pokemon-tabletop-reunited/ptr1e/releases/latest/download/system.json
```

#### Legacy Build (V12)
If you would like to use the latest build for Foundry v12, just import the following manifest into foundry: 
```
https://github.com/righthandofvecna/fvtt-ptr/releases/download/4.3.7/system.json
```

#### PTU 1.05 (V10 - Not Recommended)
If you're looking for the Non-PTR version you can install the [PTU Branch](https://github.com/pokemon-tabletop-reunited/ptr1e/tree/PTU-1.05)
Please note that this branch is no longer receiving updates and is only compatible with Foundry v10.


## 🚨 Changes From Stable 🚨
- Updated Species images to remove distortion
- Grant species capabilities as item-grants, so that they're removed if you swap species
- Added deletion behavior drop-down on item grant rule element form
- AppV2 sheet improvements (scrolling, disabled items, drag-and-drop, and style)
- Fixed throwing range for Capture activities
- Added validation against trainers sharing a folder
- Added "show party breakdown" setting to disable the party breakdown
- Added new "faint" hook/selector
- Added new `self:weight-class:*` roll option
- Added AppV2 version of Character sheets, migrated the rest of AppV1 sheets to AppV2
- Type Overwrite rule: allow subtracting types
- Quick Insert integration bugfix (don't lose content set suffix on update)
- Added `self:location:sky` and `self:location:underground` Roll Option automation
- Added Damage Base modifier display to the damage dialog
- Expanded Rule Elements (Ephemeral Effects, Apply Effects, Reminders)
- Added Condition and Keyword Immunity automation
- Added Guide to Contributing automation
- Added "Activity" system for Items (ported from D&D5e Foundry system)
- AppV2 Item sheets
- Friendship and Spirit level cap calculation now accounts for trainer advancement track
- Combined Token rule elements to a single TokenAlteration rule element
- Added Party Breakdown section to the Party sheet
- [Added Ten Strike keyword automation](https://github.com/pokemon-tabletop-reunited/ptr1e/issues/1000)
- [Added Triple Strike keyword automation](https://github.com/pokemon-tabletop-reunited/ptr1e/issues/1001)
- [Added Double Strike keyword automation](https://github.com/pokemon-tabletop-reunited/ptr1e/issues/990)
- Fix usage consumption issues for certain Status moves
- Compendium Search feature now also searches through the description field
- Categories can no longer default (or set to be) hidden on Character sheets
- **Lots of content fixes**

## 🐛 Still-Active Bugs 🐛
[Open Issues Not Fixed In Dev](https://github.com/pokemon-tabletop-reunited/ptr1e/issues?q=is%3Aissue%20state%3Aopen%20-label%3A%22fixed%20in%20dev%22)

## Links & Recommendations
- [Quick Insert](https://gitlab.com/fvtt-modules-lab/quick-insert) is an amazing addon that allows you to drag & drop all over the place even more easily. We 1000% recommend using their module in conjuncture with our system!
- [Pokemon Assets](https://github.com/righthandofvecna/pokemon-assets) adds a bunch of Pokemon-specific automation and overworld sprites!
- [Wiki](https://1e.ptr.wiki)

## Special Thanks
* [cswendrowski](https://github.com/cswendrowski) for starting this project!
* https://www.theworldofpokemon.com/ for their amazing pokedex entries 
* The Amazing People and their amazing feedback, over at the [PTR Dev Server](https://discord.gg/ptrfvtt)

## Copyright
Pokémon © 2002-2023 Pokémon. © 1995-2023 Nintendo/Creatures Inc./GAME FREAK inc. TM, ® and Pokémon character names are trademarks of Nintendo.
No copyright or trademark infringement is intended in using Pokémon content for the PTU for FoundryVTT System.

[foundry-shield]: https://img.shields.io/badge/Foundry-v14.371-success
[foundry-url]: https://foundryvtt.com/
[forks-shield]: https://img.shields.io/github/forks/dylanpiera/Foundry-Pokemon-Tabletop-United-System.svg
[forks-url]: https://github.com/dylanpiera/Foundry-Pokemon-Tabletop-United-System/network/members
[stars-shield]: https://img.shields.io/github/stars/dylanpiera/Foundry-Pokemon-Tabletop-United-System.svg
[stars-url]: https://github.com/dylanpiera/Foundry-Pokemon-Tabletop-United-System/stargazers
[issues-shield]: https://img.shields.io/github/issues/dylanpiera/Foundry-Pokemon-Tabletop-United-System.svg
[issues-url]: https://github.com/dylanpiera/Foundry-Pokemon-Tabletop-United-System/issues
