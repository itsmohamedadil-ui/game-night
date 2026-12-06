# Game Night

Party games played on phones. One person creates a room, everyone joins with a 4-letter code.
Games: **Police & Thief**, **Name Place Animal Thing** and **Night Village**.

- Hosting: GitHub Pages (free, static files only)
- Live rooms: Firebase Realtime Database (free "Spark" plan) with anonymous sign-in (no accounts)

## Files

| File | What it is |
|---|---|
| `index.html`, `style.css`, `app.js` | The app (screens, Firebase sync) |
| `game.js` | Rules and points. Change role points, `CATCH_POINTS` or `STEAL_PCT` here |
| `avatars.js` | The 16 player avatars, drawn as SVG |
| `firebase-config.js` | Your Firebase keys go here |
| `database.rules.json` | Security rules. After changing them run `firebase deploy --only database` |
| `test.mjs` | Rules check: `node test.mjs` |

## 1. Set up Firebase (about 10 minutes, one time)

1. Go to https://console.firebase.google.com, then **Add project**. Analytics can be off.
2. **Build â†’ Authentication â†’ Get started â†’ Sign-in method â†’ Anonymous â†’ Enable**.
3. **Build â†’ Realtime Database â†’ Create database**. Pick a location near you and start in **locked mode**.
4. In the database, open the **Rules** tab, paste the contents of `database.rules.json`, then **Publish**.
5. **Project settings (gear) â†’ Your apps â†’ Web (`</>`)**. Register an app (no hosting needed) and copy the `firebaseConfig` values into `firebase-config.js`. Make sure `databaseURL` is included; it's shown on the Realtime Database page.
6. After you publish the site (step 2 below), go to **Authentication â†’ Settings â†’ Authorized domains** and add `YOUR-USERNAME.github.io`.

The values in `firebase-config.js` are meant to be public. The rules are what protect the game: each player can read only their own card.

## 2. Publish on GitHub Pages

1. Create a new repository on GitHub, for example `game-night`.
2. Push this `games` folder's contents to it:
   ```
   git init
   git add .
   git commit -m "Game Night"
   git branch -M main
   git remote add origin https://github.com/YOUR-USERNAME/game-night.git
   git push -u origin main
   ```
3. In the repo, open **Settings â†’ Pages**, set Source to **Deploy from a branch** with branch `main` and folder `/ (root)`, then **Save**.
4. After a minute the game is live at `https://YOUR-USERNAME.github.io/game-night/`.

## Run it on your PC

```
python -m http.server 5500
```
Then open http://localhost:5500. `localhost` is already an authorized Firebase domain. To test multiplayer alone, open 4 browser windows (use private windows so each one gets its own player).

## How Police & Thief goes

1. The host taps **Create a room** and shares the code or invite link. Everyone picks an avatar next to their name.
2. With 4 or more players online, the host taps **Deal the cards**.
3. Each player presses and holds their card to see their role. The card hides again when they let go.
4. Everyone sees who the Police is. The Police picks a suspect and taps **Arrest**.
5. Scores update: correct guess means Police +500 and Thief 0. Wrong guess means Police 0, Thief +500, and the Thief steals 10% of every other player's total.
6. The host chooses **Next round** or **End game**. When the game ends, the top score wins.

## How Name Place Animal Thing goes

1. Pick the game on the home screen, then **Create a room**. 2 or more players.
2. The host taps **Start round**. A letter spins and lands (never Q, X, Y or Z, and no repeats until all letters are used).
3. Everyone has 60 seconds to write a Name, Place, Animal and Thing starting with that letter. Nobody can see anyone else's answers yet.
4. Finished early? Tap **I'm done**. When every online player is done, the round ends without waiting for the timer. Tap again to undo.
5. On the check screen, tap âœ— on answers you think are wrong. If more than half of the other players cross an answer, it scores 0.
6. The host taps **Lock scores**. A unique answer scores 10, a shared one 5, and a blank, wrong-letter or crossed one 0.

## How Night Village goes

1. 5 or more players. The host taps **Deal the roles**. Each player holds their card to see it: Wolf (2 Wolves from 8 players, and they know each other), Doctor, Detective or Villager.
2. **Night:** everyone secretly picks a player, so nobody can tell who has a power. The Wolf's pick is knocked out, unless the Doctor picked the same person. The Detective's card shows whether their pick is a Wolf.
3. **Day:** everyone hears who was knocked out and their role. Argue, then vote. When everyone has voted (plus 4 seconds to change your mind), the top vote is sent away. A tie sends nobody. The host can tap **Wake the village now** or **Count votes now** if someone is slow.
4. Villagers win when every Wolf is out. Wolves win when they equal the rest. Each winner gets 500, plus 200 if still standing.

## Switching games

In the room lobby the host sees both game tiles and can pick either one. After any round, **Play a different game** goes back to the lobby. Scores carry over, so the leaderboard covers the whole night.

## End of the night

When the host ends the game, everyone gets a cheeky one-line verdict (1,779 possible) that fits their final place: winner, close win, tie, runner-up, middle, last, or zero points. Your own line pops up first with hazard-stripe alert colours, a rimshot and a laughing crowd (the Sound button mutes it). The lines change every game, and everyone's phone shows the same ones. Edit them in `ROASTS` in `game.js`.

## Known limits

- The host's phone does the scoring. If the host closes the app mid-round, the round waits until they come back.
- The host could technically peek at everyone's cards using browser developer tools. Fixing that needs Firebase Cloud Functions, which is on the paid plan.
- Old rooms stay in the database. That's harmless at this size; you can delete `rooms` in the Firebase console now and then.

## Adding another game

Add an entry to `games` in `game.js` with its own rules functions, then add its screens in `app.js`.
