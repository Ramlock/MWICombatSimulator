# Userscript change log

The userscripts in this folder are separate from the simulator. Their changes are listed here, never in the simulator's patch notes (`patchNote.json`). Keep each script's `@version` equal to its latest section.

## MWI Combat Tracker (`mwics-exporter.user.js`; called MWICS Exporter up to 0.4.1)

### 0.18.0 (2027-01-01)

- Damage panel: "Origin not known" now shows only for an ability that two members of the party have and nobody was seen to cast. Before, a buff or debuff that only one member has could stand there too, beside that member's own line. A session already under way is put right at the first fight after the page is loaded.
- Damage panel: a debuff an enemy puts on a player no longer counts as the help of a teammate who has the same ability.
- "Where it comes from": your own debuffs on the enemies, like Toxic Pollen, have a line under "Own abilities" with what they add to your damage. Before, that was spread over all the other lines. What they add to teammates stays under "gave".
- "Where it comes from": a coffee has its full name, so Ultra Magic Coffee is no longer called Magic Coffee.
- "Health and mana" is a view of its own beside "By ability" and "Where it comes from", and its figures are in HP/s and MP/s.
- "Health and mana" shows Coin a day: what the food you ate cost, and what your regeneration, heals and life steal saved you, at the price of the food you wear. The prices are the asks of the game's public market file, which the script now reads from the game's own site. It sends nothing with that, and needs no new permission.
- Damage panel: the session starts over by itself when combat was stopped and started again. The rooms of the Labyrinth stay one session, and so do the runs of a dungeon. "Start a new session in the damage panel" in Settings turns it off.
- Without the helper (the program that saves your recording to a file) the script no longer talks about one: "Status" says how much is recorded, and "Set helper token" answered with nothing no longer turns the sending on. Both helper entries of the menu say that they are only for it.
- The warnings about the helper say that importing and the damage panel work without it, and how to turn the sending off.
- Damage panel: the session that ended stays readable as "Last session" until the next one ends, also after the page is loaded again. Before, "New session" threw it away.

### 0.17.4 (2027-01-01)

- "Import party from game" and "Copy export" also have the XP of your combat skills, so the What-if window counts a charm from where you are inside each level, not from the level's beginning. "Copy group export" never has it; "XP of each combat skill" in Settings turns it off.
- Every export says which kind of character each player is (Standard or Ironcow), when the game shows it, so the What-if window offers MooPass only to those it helps.

### 0.17.3 (2026-12-31)

- "Import party from game" has your setup as it is in the game now: triggers, abilities, food, drinks, talismans, house rooms, achievements and guild buffs. Before, a change of one of these was in the import only after the game page was loaded again.
- "Import party from game" also has the Coin you hold at that moment, so your budget in the What-if window starts at it. "Copy group export" never has it, as before; "Liquid Coin" in Settings turns it off.
- A change that the game sends in several parts, as when a loadout is put on, is in the import whole, about half a second after its last part.
- Recorder: a change of your setup opens a new window, so each recorded window names the setup its fights were fought with. A fight during which the setup changed (a house room built, say) carries `mixed` in the file. A profile opened after combat was stopped no longer puts your new setup on the window before.

### 0.17.2 (2026-12-27)

- New: when the recording has stopped, the game page reloads by itself: after 10 minutes of a fight with nothing at all from the game, or when two fights in a row cannot be read. A notice counts down 30 s first; "Not now" keeps the page. The countdown waits while there is unsent text in the chat box. It happens at most once an hour, and what was recorded, the fight under way too, is saved before it; that fight still counts as one when it goes on after the reload. Not when the game has closed the session of this page, as when the server stops. "Reload the game page by itself when the recording has stopped" in Settings turns it off; the notices of 0.17.1 stay.
- Item's tooltip: the line for an item you do not wear says "while alive": it is about the damage you do while you live, and does not count that you may die more or less often with the item. When the item changes your healing (Bloom, healing amplify or life steal), one more line in amber says so: "Changes your healing: extra deaths are not counted".
- Damage panel: after a change of the window's width, the chart is drawn again for it, also when no fight is under way. Before, it stayed squeezed until the next fight.
- Recorder: a food eaten more than once in the same fight is counted each time. Before, it counted once per fight, so about a tenth of the foods with a steady use was missing from the recording, and what the later ones healed had no source.
- Damage panel: in a window up to 500 px wide, the buttons "This fight", "Session", "Dealt" and "Credited" are on a second line under the title. Before, they were cut off; in Portuguese, the last one lost its end in a wide window too.
- Damage panel: the lines of "Session" have a point each 3 s from the start, like those of "This fight". Before, each finished fight was one point, so the first minutes showed only a few. As a session grows, its points are still joined two by two, so there are never more than 60. A session already under way when the script is updated keeps the longer points it has.
- Damage panel and recording: after the game page stood still, the fights it then reads at once get their real length and the right buffs, and a line in amber says that they are estimated. Such a fight carries `late` in the file. Before, they were saved as a second or two long, with the wrong buffs counted.

### 0.17.1 (2026-12-27)

- Recorder: an error while a battle start is read costs that fight only. Before, one such error stopped the recording, the damage panel and the sending until the page was reloaded, and nothing said so.
- Recorder: when combat is stopped, the last fight ends at its last update. Before, it lasted until combat was started again, so a pause of hours counted as recorded time with no loot.
- Recorder: the first fight after a change of zone is recorded under the new zone. Before, it went under the zone before it.
- Recorder: a break in the connection of more than a minute is marked in the recording (a new fragment of the window). Before, the message the game sends first after a reconnect hid it.
- "Import party from game" gives the party of the character you play. Before, until that character's first fight it could give the party another of your characters last fought with, or a party you had left.
- "Only my own data" leaves out everything of the other party members. Before, their buff changes and casts still went into the file and to the helper, and so did whole fights that were already waiting to be sent when it was turned on.
- Recorder: the food use of the last four fights before you switch to another tab is right in the helper's file too. Before, those fights were sent the moment the tab was hidden, before the last food ticks were counted.
- New: when two fights in a row cannot be read, a notice says so and stays until a fight is read whole again.
- New: when a fight is under way and the game has sent nothing of it for 10 minutes, a notice says that the connection may be lost and nothing is recorded. It goes at the next battle message. Not in the Labyrinth, which has rooms with no fight.

### 0.17.0 (2026-12-27)

- New: on an item's tooltip, one line says what the item would do to your damage in the zone you fight in: "In place of <the item you wear>: +3.2 % (+410/s) vs <zone>, this fight", green for more and red for less. On an item you wear it says how much of your damage it brings: "Share of my damage". It works from your own recorded damage and the game's formula, with enhancement, belt, talismans, Talisman Power, levels, buffs and the enemies of the zone counted. Before the first fight it uses the last zone you fought in, and says so. "On an item's tooltip" in Settings turns it off.
- What the line does not know: an item that would change the order of your casts or how long your mana lasts. When the gear the page knows does not give the stats the game sent, no line is shown.
- Damage panel: a new view in your own details, "Where it comes from", beside "By ability". It splits your damage a second between levels, gear, enhancement, talismans, house rooms, coffee, other buffs and each teammate's buffs; a line opens into what is in it. Under it, the health and mana you really gained a second: regeneration, food and drinks, heals, life steal, mana leech and Ripple.
- Your exported gear and skill levels follow the game: an item changed or a level gained after the page was loaded is in the next export. Before, both were those of the page's load.
- A script the script manager takes for a new one, because its name changed, asks the helper for its token again by itself when this browser sent to a helper before. It works from the first run of this version on.

### 0.16.3 (2026-12-24)

- The belt is in the exported gear, yours and that of a teammate whose profile you opened. Before, it was left out, so the simulator showed no belt. Open a teammate's profile once more to get their belt.
- Damage panel: the talismans Overkill, Shatter and Smite are known. The damage Overkill stores from a kill and adds to the next hit is its wearer's own; before, a part of it went to the teammates whose buffs were on. After a killing hit that was no crit the stored amount is an estimate, so that next hit's teammate parts are marked ≈.
- Damage panel: Mayhem's and Pierce's new bonus against the last enemy is its owner's own.

### 0.16.2 (2026-12-19)

- Recorder: your own character is known even when the script starts after the game has sent the character data (the game's own connection names it). Before, such a session marked no player as you until the game reconnected or the page was reloaded, so its fights carried no talisman list.
- Recorder: in such a session your talismans and belt are the ones last seen for that character, with the time they were seen (`savedAt`). When none were ever seen, the talisman list is null, not empty.
- Damage panel: a fight the game sends again after a reconnect counts once in the session, with the damage and the time of both parts. The time away counts for 6 s at most, as any pause does. The recording is unchanged: it still has a row for each part.
- A token the helper gives is accepted whatever its letters are: one with an "s" in it was refused, and one with a space in it could be taken.

### 0.16.1 (2026-12-15)

- Damage panel, Credited: the lines now follow the switch also for a session begun before 0.16.0 (its earlier points get their credited part from the session's own sums), so each line ends at its bar.
- A player's details in Credited: each ability's figure is split into its exact part (plain, solid bar) and its estimated part (≈, striped bar); an ability's own hits are exact (the hit less the teammates' parts, as in the player's bar), so the figures add up against "Added to teammates". The figure column is wide enough for both parts on one line.
- "By enemy" in a player's details folds, closed at first; the panel remembers it.

### 0.16.0 (2026-12-15)

- Damage panel: a new switch, Dealt / Credited, beside This fight / Session. Credited moves what a player's buffs and debuffs added to teammates' damage (an aura, Toxic Pollen's debuff) from the teammates' bars into that player's bar, in the teammate's colour; the bars add up to the same party total. "a second", "share", the sort and the lines follow the switch, and a player's details list what each ability added to teammates. The panel remembers the choice.
- A player's details show a buff that is partly exact and partly an estimate (Critical Aura) as both parts, the way the bar shows them.

### 0.15.1 (2026-12-15)

- Damage panel, Session view: each line now shows the session's average damage a second up to that time, so it ends at its bar's value and the names at the lines' ends come in the same order as the bars. This fight is unchanged.

### 0.15.0 (2026-12-13)

- New: a live damage panel over the game page. One bar per player, for this fight or the whole session, with damage a second and the share of the party's damage. It shows itself at the first fight; drag its title to move it, "–" folds it, and "Damage panel" in Settings turns it off. The game's own screen is not changed.
- Each bar shows which part of a player's damage came from teammates' buffs, in that teammate's colour, and "gave" says what a player's buffs added to the others. Striped parts and ≈ are estimates: buffs that work by chance or speed, and an aura whose strength the game has not sent yet.
- Under the bars, a line per player over time. Click a player for the damage by ability and by enemy, the hit rate and crit rate, and what each teammate's buff added. "Who helped whom" shows it all in one table.
- The session goes on after a page reload. It starts over when you change zone or party, or with "New session".
- The panel reads what the combat recorder reads, so it needs "Combat recorder" on. The recording itself is unchanged.

### 0.14.0 (2026-12-12)

- "Copy character export" and your own slot of the party for the simulator page ("Import party from game") also carry your guild's level of each combat shrine (Force, Tempo, Spirit, Rarity, Scholar), under the same "Guild buffs" switch. The simulator's What-if window fills its guild shrine level fields from it. Other party members' profiles do not show their guild's shrine levels, so their slots carry none. Nothing else changes.

### 0.13.2 (2026-11-21)

- The recorded combat data can no longer grow until Tampermonkey cannot start the script (Chrome's 64 MiB message limit, which also stopped the other scripts on the game page): each save keeps the recording of each game server under 8 MiB, dropping the oldest fights, windows and task lines first. A dropped row the helper never got is counted, and Status now shows the `dropped` count. A script already past the limit cannot start to trim itself: its recorded data has to be cleared in Tampermonkey first.

### 0.13.1 (2026-11-16)

- Sending to the helper from a game tab in the background no longer sends the same fights again and again. A background tab can handle the helper's answer only after the script has given up waiting for it (30 s); that late answer now still counts, and a batch whose answer is still due is not sent again. A request that never gets an answer is sent again after 5 minutes, so nothing is lost. The browser console notes each late answer counted. Nothing else changes.

### 0.13.0 (2026-11-16)

- "Copy character export" and your own slot of the party for the simulator page ("Import party from game") also carry your whole talisman inventory: every talisman you own, equipped or not, with its slot, each line with its grade and value, the locked line, and a roll waiting to be accepted (kept apart from the talisman's own lines). A new switch in Settings, "Talisman inventory", beside "Inventory", turns it off. Other party members' talismans cannot be seen, so their slots carry none. The simulator keeps it with your inventory and does not use it yet; the equipped talismans it counts are unchanged.

### 0.12.0 (2026-11-15)

- The party copy says how old each member's profile is: "slot 2: complete, profile opened 3 h ago". A profile opened before the current fight began, or whose abilities differ from the fight's, is marked "OLD profile" (never "complete"), and the notice asks you to open that member's profile in the game, then copy again. Levels, gear, triggers, house rooms, achievements and guild buffs of other members come only from their profile as you last opened it; abilities, food and drinks are always taken from the fight. The same notice shows on the simulator page's "Import party from game".
- The copied party carries, per member, when that profile was opened (`profileSeen`). The simulator ignores it: the import is unchanged.
- With the recorder sending to the helper, each recorded window also carries the party copy as it stood for that window (with the profile ages), so a later comparison reads the setup of that very fight. With "Only my own data" on, only your own slot is kept.

### 0.11.0 (2026-11-14)

- Your equipped talismans reach the simulator: "Copy character export" and your own slot of the party for the simulator page ("Import party from game") carry your talisman lines and talisman power, with the equipped gear (the same switch). The simulator shows them with that player's equipment and counts them, in its own runs and in What-if searches. Other party members' talismans cannot be seen, so their slots carry none. A character with no talismans carries nothing new.
- The recorder's healing figures: Bloom's figure no longer counts Life Drain's drain. HP gained in the update of your own Life Drain cast is now under Life Drain, and Bloom's figure holds only updates of casts whose ability does not heal by itself. The game does not say which source each heal came from, so a heal ability's figure (Quick Aid, Life Drain) still includes a Bloom heal that landed in the same update; the export says so in its `healedBySource` note.

### 0.10.1 (2026-11-13)

- Several game tabs open at once no longer overwrite each other's recording: a save adds to what the other tabs saved (fights, windows, task lists, counters and the list of what was already sent), and a fight another tab already sent is not sent again.
- Several tabs also keep each other's party profiles: a member's profile seen in any tab stays (the newest 20 players are kept); the party itself is the one of the last tab to save.
- A labyrinth run is noted as the zone of the fights that follow, so a labyrinth fight no longer carries the previous combat zone and starts its own window.
- One party snapshot per character: each game tab also saves its own character's party (the newest 10 characters are kept). On the simulator page, when two or more characters are stored, a drop-down beside "Import party from game" picks which one to import (name and time of the last save, the most recent selected); with one or none the button works as before.
- The test server: the script also runs on test.milkywayidle.com and keeps that server's recording, sent list, party and snapshots apart from the live server's; what it sends to the helper says which server it came from, and the Status entry says "(test server)" there.
- Equipped talismans: each fight records every player's talisman power and slot count as the game shows them and, for your own character, the equipped talismans (grade, value, locked, unique) and the belt.
- On the test server each fight also keeps raw per-update rows, for checking how an ability's effects land.
- For a user of 0.10.0 (a build that was never published): this also brings everything from 0.9.1 to 0.9.4. Sending to the helper starts off on a fresh install that never held a token; the import button follows the page's language; the party for the simulator page carries your inventory and learned abilities; and a lost request no longer stops sending.

### 0.9.4 (2026-11-13)

- Fix: sending to the helper could stop for good until the page was reloaded. If the script manager lost a request and never answered it, the script kept waiting for that answer and sent nothing more. Now a request with no answer after 30 seconds counts as failed and the usual retry takes over.

### 0.9.3 (2026-11-13)

- The party the script leaves for the simulator page ("Import party from game") now also carries your own character's inventory and learned abilities, written as "Copy character export" writes them (the same switches apply; Coin stays out, and no other member has either). The page keeps them only in its own browser storage, for the What-if searches that need them ("Items you own", "Abilities"); they never reach a simulator slot. The party text the "Copy group export" menu entry copies is unchanged. An import from an older script behaves as before.

### 0.9.2 (2026-11-13)

- The "Import party from game (MWI Combat Tracker)" button the script adds to the simulator page now follows the page's language: in Portuguese it reads "Importar grupo do jogo (MWI Combat Tracker)", in Chinese "从游戏导入队伍 (MWI Combat Tracker)", in English and in any other language as before; it changes when the page's language buttons are pressed. Nothing else changes: the script's other texts (menus, settings, notices) stay English.

### 0.9.1 (2026-11-13)

- Changed default, for fresh installs only: an install that has never held a helper token now starts with **Send to the helper** switched off, so without a helper there is no "no helper token" warning, no token ask and no retries, and nothing to set. An install that holds a token, or has a stored choice for the switch, behaves as before. Reading "ever held": no switch choice is stored and the script's token entry does not exist (an entry emptied by hand counts as held; one lost with the browser's data counts as never held, so a helper user in that case ticks the switch once).
- Ticking **Send to the helper** in Settings asks the helper for the token at once; with the switch off the script never asks, warns or retries. With it on, a missing token still shows the warning when the helper cannot be reached, and a held token is never asked for again. The recording stays in the browser either way.

### 0.9.0 (2026-11-09)

- Simpler install: you no longer paste the helper's token. When the script holds no token it asks the helper for it, once when the game page loads (and again at 2 s, 4 s, 8 s and so on, up to 60 s, while it still has none), and stores the answer. The helper hands the token only to a script manager on the same machine; a web page cannot read it. The menu entry **Set helper token** stays as a manual override, and a token you pasted is never replaced. After updating the script, restart the helper once (the helper needs the new `/token` route).
- A warning now shows by itself on the game page, once per page load, when the recorder is on and the script still has no helper token: "MWI Combat Tracker: no helper token, so nothing is sent to the helper. The recording stays in this browser." It goes away when the token arrives. Before, a missing token showed nothing until you opened the Status menu entry.
- The script's name and namespace are unchanged, so an update keeps your settings, your recording and the list of what was already sent.

### 0.8.0 (2026-11-09)

- The party snapshot the simulator page reads now also says which players to tick (the slots of the party) and which zone and tier the group is fighting, and the "Import party from game" button ticks those players and sets that zone and tier (a dungeon switches the dungeon option on first). The zone and tier come from the game's own party and action messages, which the script now also reads (read-only, like the others). Idle, or in the Labyrinth, there is no zone or tier and the page keeps what it has; a zone or tier the page does not offer is left as it is. An older snapshot, or an older simulator page, imports exactly as before.
- "Copy group export" now copies the slots plus `selected` and `fight` as top-level keys beside them (never inside a slot), so the simulator's own paste box can tick the players and set the zone and tier too. Note: the original simulator ignores the extra keys, and an older build of our page (before this change is published) shows two junk players named `selected` and `fight` when such a copy is pasted into it.

### 0.7.3 (2026-11-08)

- The combat recording now keeps every damage hit you and your party deal, not only the totals: when it happened, who dealt it, which ability, which enemy, how much, and whether it hit, missed or crit. Each fight stores them as one short packed text, about 70 KB per hour of fighting (the totals stay as they were). The "own character only" export keeps only your hits. A fight stores at most 20000 hits; any beyond that are counted, not kept. Damage you take is not stored hit by hit yet.
- The party export and the character export now include the trinket slot (the task badge). The simulator does not read that slot yet, so importing it changes nothing there.

### 0.7.2 (2026-11-08)

- Fix in the combat recording: a critical hit is now counted only when the hit did damage. Before, an attack that did no damage but carried the critical flag was counted as a critical hit, which put more crits than hits in some sources. Those events are now kept in a new field `critsOnMiss` next to `crits`, so nothing recorded is lost. Recordings made before this version keep their old crit counts.

### 0.7.1 (2026-11-08)

- No change you can see. Adds two calculation functions for working out how much each damage bonus added to a hit (what the hit loses without that one bonus) and each bonus's even share of the total. Nothing calls them yet and nothing is shown; they will be used once the damage formula is fed from the recording.

### 0.7.0 (2026-11-08)

- A teammate's guild buff levels now come from their shared profile: open the profile in the game, then import or copy the party. The notice names the teammates whose guild buffs came from their profile. This corrects 0.6.1, which said a profile does not carry them. A profile opened before this version holds no guild buffs: open it again.

### 0.6.1 (2026-11-08)

- The notice after a party import or group copy no longer suggests that opening a teammate's profile fills in missing guild buffs: a profile does not carry them. The notice now says to set them in the simulator, and the profile advice names only the missing parts a profile does carry (levels, gear, abilities, triggers, house rooms, achievements).

### 0.6.0 (2026-11-08)

- The per-player colouring was removed at the user's request: damage numbers go back to the game's red, teammates' names go back to plain, and the "Teammate colours" settings and the miss ring are gone. Colours you picked stay in the script's storage, unused.

### 0.5.1 (2026-11-08)

- New default teammate colours, slot 1 to 5: magenta, gold, lime, indigo, brown (best first, since slot 1 is filled most often). Colours you picked yourself stay as they are.
- A miss on an enemy keeps its grey fill and gets a thin ring in the colour of the teammate who missed, when the tracker knows who it was.

### 0.5.0 (2026-11-08)

- Renamed from MWICS Exporter to MWI Combat Tracker. Your script manager sees the new name as a different script: install this version, then remove MWICS Exporter. Settings and the stored combat recording do not carry over, so copy or save the recording from the old script first if you want it.
- New: teammate colours. The damage numbers on enemies are drawn in the colour of the teammate who dealt the hit, and each teammate's name in the combat window is drawn in the same colour. Each party slot has a default colour (never red) until you pick one in Settings, under "Teammate colours"; a picked colour follows that player whatever their slot.
- A hit the tracker cannot tie to one teammate (several hits merged into one number, damage with no known attacker) keeps the game's red. That colour can be picked in Settings too. Critical hits keep their orange glow; misses and heals are not recoloured.
- Display only: it changes what your own page draws, never anything sent to the game.

### 0.4.1 (2026-11-08)

- The "Import party from game" button on the simulator page now sits in its own row with a gap above it, and no longer shifts the Dark Mode toggle.
- The shared-profile fields the group export reads were checked against real profiles; no change was needed.

### 0.4.0 (2026-11-08)

- New menu command "Copy group export (party, for Group Combat import)": copies your whole party in the format of the simulator's Group Combat "All players import". Your own slot is complete. For the others, abilities, food and drinks come from the battle; levels, gear, triggers, house rooms and achievements appear once you open that member's profile in the game. Anything not available is left out, so the simulator keeps its current value for it. Guild buff levels of the others are not available.
- On the simulator page (the fork's site and local copies) the script adds an "Import party from game" button that imports the party straight from the open game tab, with no copy and paste. It refuses when the game tab has not shared a party or the data is more than 30 minutes old.
- Still read-only toward the game.

### 0.3.0 (2026-11-07)

- The combat recording can be written to a file on your own computer while you play, through a small helper program that you run yourself (queue, retry, and a one-time token pasted from the menu).
- New menu command "Save combat recording (file)" downloads the recording as a file, without a helper.
- Menu commands renamed: "Copy character export" (player, gear, inventory), "Copy combat recording" and "Clear recorded combat data".

### 0.2.0 (2026-11-07)

- Records the whole party's combat while you play.
- New menu commands "Copy loot export" and "Clear recorded loot".
- New setting to export only your own character.

### 0.1.1 (2026-11-04)

- The export carries the combat gear slots only.

### 0.1.0 (2026-11-04)

- First version: reads the character data the game sends (read-only), with ten toggles for what to include, and copies the export to the clipboard.

## Guild Chat Export (`mwics-guildchat.user.js`)

### 0.2.0 (2026-11-15)

- The party chat is kept too: live party lines, deletions and the party history handed over on connect go to the helper, which writes them to their own file beside the guild one (`party-YYYY-MM.jsonl`). Every other channel, whispers included, still never leaves the page.
- Every line now says its channel. A helper from before this version gets guild lines only, as before; party lines start once the helper is updated.
- Fix: lines were skipped with no gap note when another tab (the test server, or another character) had sent a newer line. Every line now says its server and character, so the helper can keep only the ones it records; and when the last recorded line is not in the history the game hands over, the whole history is sent and the helper drops what it already has.
- The Status message says "MWICS Chat Export", like the other messages.

### 0.1.1 (2026-11-13)

- Fix: in a background tab the chat record fell hours behind and could stop. The script sent one line at a time and read the next line only after the helper had answered, so when the browser held the tab back each line waited for the next moment the tab was allowed to run. Now every line is taken the moment it arrives and everything waiting goes to the helper together in one send.
- Fix: a request the script manager never answers no longer stops sending until the page is reloaded; after 30 seconds it counts as failed and the usual retry takes over.

### 0.1.0 (2026-11-07)

- First version, optional: saves your guild chat live to a file on your own computer through a small helper program that you run yourself.
- Only reads what the game already shows you, never types in the chat, and does nothing without the helper.
