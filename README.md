# BASH hockey

A two-player online remake of the 1995 Back Alley Street Hockey tabletop game. No accounts, no server of its own: open a room, send the link, play. Fan-made, not affiliated with Hasbro.

## Play

- **Start a room** gives you a four-letter code and a link. The game starts when the other person opens it.
- **Find a game** pairs you with anyone else who pressed it.
- **Play the CPU** has three levels.

If someone drops out, the game is held, and reopening the link puts them back with the score kept.

| | Mouse and keys | Touch |
|---|---|---|
| Slide the rod | push and pull | right side, drag up and down |
| Twist the rod | move sideways | right side, drag sideways |
| Wrist snap (shot) | click; right-click for the other way | right side, tap |
| Goalie | `A` `D` slide, `W` kicks | left side, drag and tap |
| Reach for the next rod | `Q` `E`, two-finger swipe or wheel | buttons |
| Grab a rod by number | `1` `2` `3`, as marked on the wall | buttons |
| Bang the table | `B` | button |
| Time-out, camera, sound | `T` `C` `M` | buttons |

Arrow keys and space also work a rod. Rods switch by themselves to whoever can reach the ball; you can turn that off under Controls.

Layout and rules follow the toy's manual: each side has a goalie, one defenseman in front of the goal and two wings up by the other one. Three periods. If it's level, two minutes of overtime where the next goal wins, and after that it's a tie. A ball that drops into a sewer (the slots midway along both long walls) is dropped again while the clock runs. One departure: in the manual, moving the table is a penalty. Here, banging it is how you free a dead ball.

## Run it

```bash
python3 serve.py          # http://localhost:8820, this computer only
python3 serve.py --lan    # also open to other devices on your Wi-Fi
./publish.sh              # GitHub Pages: a public repository and page
```

It is plain static files, so any web host works. The page needs the internet to match players, even on your own computer.

## How it works

| File | Job |
|---|---|
| `js/sim.js` | Physics and rules, 60 steps a second. Gives the same bits in every browser. |
| `js/session.js` | Keeps two copies of the game in step: guesses the opponent's hands, rewinds when wrong |
| `js/net.js` | Rooms. PeerJS's free matchmaker introduces the browsers, then they talk directly (WebRTC). |
| `js/input.js`, `js/bot.js` | Your hands, the CPU's hands |
| `js/view.js`, `table.js`, `figures.js`, `lcd.js` | Everything you see, drawn in code with three.js |
| `js/audio.js` | Every sound, made in code; no recordings |

**After changing `sim.js` or the messages, raise `VERSION` in `js/main.js`,** so an old open page refuses to play a new one instead of drifting apart.

**Known limit:** two people on strict networks (some offices, campuses and mobile carriers) can't connect directly, and there is no relay to fall back on. `ICE` in `js/net.js` shows where to add a TURN server.

`?dev` puts the game's insides on `window.bash`; `?lag=60&jitter=30` delays what that side sends.

## Tests

```bash
node test/sim.test.mjs        # physics, reach, identical replays
node test/net.test.mjs 25     # simulated online games with lag, stalls and dropped links
node test/human.test.mjs      # a scripted casual player against each CPU level
node test/input.test.mjs      # changing rods: keys, trackpad swipes, wheel
node test/audio-check.mjs     # the sound code
```

`test/audio.html` checks the sounds in a real browser, and `test/look.html` draws stills of the table.

## Vendored code

`vendor/peerjs.min.js` is PeerJS 1.5.5. `vendor/three.min.js` is three.js r188 bundled with esbuild (`--bundle --minify --format=esm`) from:

```js
export * from 'three';
export { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
export { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
export { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
```
