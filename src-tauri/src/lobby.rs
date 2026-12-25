//! Which hero you are in your own lobby (the hideout) and when the match started, from the log the game writes when it is started with `-condebug`.
//! Read-only. Without that log, or in a friend's hideout, there is no answer and the app waits for the match.
use std::{collections::HashSet, fs::File, io::{Read, Seek, SeekFrom}, path::PathBuf};

const HIDEOUT: &str = "dl_hideout";

#[derive(serde::Serialize, Clone, Debug, Default, PartialEq)]
pub struct Lobby {
    pub here: bool, pub hero: Option<String>,
    /// Local time at which the match clock started, as the log writes it: "12/25 03:27:12".
    pub start: Option<String>,
}

/// Follows the log: every look only reads what is new.
#[derive(Default)]
pub struct Log { path: PathBuf, start: Vec<u8>, at: u64, rest: Vec<u8>, now: Lobby, bots: HashSet<String>, countdown: bool }

impl Log {
    pub fn new(path: PathBuf) -> Log { Log { path, ..Log::default() } }

    /// None when there is no log.
    pub fn look(&mut self) -> Option<Lobby> {
        let mut f = File::open(&self.path).ok()?;
        // The game starts the log again each time it opens. The first lines hold the time, so they tell.
        let mut start = Vec::new();
        f.by_ref().take(200).read_to_end(&mut start).ok()?;
        let len = f.metadata().ok()?.len();
        if len < self.at || !start.starts_with(&self.start) { *self = Log::new(std::mem::take(&mut self.path)); }
        self.start = start;
        f.seek(SeekFrom::Start(self.at)).ok()?;
        let mut new = Vec::new();
        self.at += f.take(64 << 20).read_to_end(&mut new).ok()? as u64;
        self.rest.append(&mut new);
        let whole = self.rest.iter().rposition(|b| *b == b'\n').map_or(0, |i| i + 1); // the last line can be half written
        let lines: Vec<u8> = self.rest.drain(..whole).collect();
        for line in String::from_utf8_lossy(&lines).lines() { self.read(line); }
        Some(self.now.clone())
    }

    fn read(&mut self, line: &str) {
        let after = |mark: &str| line.split_once(mark).map(|x| x.1.trim());
        if let Some(map) = after("[Client] Map: ") {
            let map = map.trim_matches('"');
            // Between two maps there is an empty one.
            let here = map == HIDEOUT || (map == "<empty>" && self.now.here);
            self.now = Lobby { here, hero: None, start: self.now.start.take().filter(|_| !here) };
            self.countdown = false;
            self.bots.clear();
        } else if after("Host activate: Quitting").is_some() {
            self.now = Lobby::default();
        } else if let (Some(state), false) = (after("OnGameStateChanged: "), self.now.here) {
            // Coming back after a lost connection skips the countdown. Then the clock we had is the right one.
            match state.split(' ').next() {
                Some("PreGameWait") => { self.countdown = true; self.now.start = None; }
                Some("GameInProgress") if self.countdown => { self.countdown = false; self.now.start = line.get(..14).map(String::from); }
                Some("PostGame" | "End") => self.now.start = None,
                _ => {}
            }
        } else if let Some(bot) = after("Created bot ") {
            if let Some((id, _)) = bot.split_once('/') { self.bots.insert(id.into()); }
        } else if let Some((id, hero)) = after("[Server] Loaded hero ").and_then(|x| x.split_once('/')) {
            // Two practice bots stand in the hideout too.
            if self.now.here && !self.bots.contains(id) { self.now.hero = hero.strip_prefix("hero_").map(String::from); }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    const HOME: &str = "12/25 01:23:59 [Client] Map: \"<empty>\"\n12/25 01:24:04 [Client] Map: \"dl_hideout\"\n12/25 01:24:04 Created bot 354/hero_inferno/hero_inferno at location 1 2 3\n\
        12/25 01:24:05 [Server] Loaded hero 354/hero_inferno\n12/25 01:24:06 [Server] Loaded hero 360/hero_orion\n";

    #[test]
    fn follows_you_from_the_hideout_to_the_match_and_back() {
        let path = std::env::temp_dir().join(format!("dbh-lobby-{}.log", std::process::id()));
        let add = |t: &str| std::fs::OpenOptions::new().append(true).create(true).open(&path).unwrap().write_all(t.as_bytes()).unwrap();
        let _ = std::fs::remove_file(&path);
        let mut log = Log::new(path.clone());
        let is = |here: bool, hero: Option<&str>| Some(Lobby { here, hero: hero.map(String::from), start: None });
        assert_eq!(log.look(), None);
        add(HOME);
        assert_eq!(log.look(), is(true, Some("orion"))); // not the bot
        add("12/25 01:25:00 [Server] Loaded hero 360/hero_ne");
        assert_eq!(log.look(), is(true, Some("orion"))); // half a line
        add("cro\n");
        assert_eq!(log.look(), is(true, Some("necro"))); // you picked another hero
        add("12/25 01:25:27 [Client] Map: \"dl_hideout\"\n");
        assert_eq!(log.look(), is(true, None)); // in a friend's hideout
        add("12/25 01:27:26 [Client] Map: \"start\"\n12/25 01:27:30 [Server] Loaded hero 9/hero_haze\n");
        assert_eq!(log.look(), is(false, None)); // in a match
        let clock = |t: Option<&str>| Some(Lobby { start: t.map(String::from), ..Lobby::default() });
        add("12/25 01:27:40 OnGameStateChanged: PreGameWait (6)\n");
        assert_eq!(log.look(), clock(None));
        add("12/25 01:28:10 OnGameStateChanged: GameInProgress (7)\n");
        assert_eq!(log.look(), clock(Some("12/25 01:28:10")));
        add("12/25 01:40:00 [Client] Map: \"<empty>\"\n12/25 01:40:20 [Client] Map: \"start\"\n12/25 01:40:25 OnGameStateChanged: GameInProgress (7)\n");
        assert_eq!(log.look(), clock(Some("12/25 01:28:10"))); // lost the connection and came back
        add("12/25 02:01:59 OnGameStateChanged: PostGame (8)\n");
        assert_eq!(log.look(), clock(None));
        std::fs::write(&path, HOME.replace("01:2", "03:1").repeat(30)).unwrap(); // the game was started again
        assert_eq!(log.look(), is(true, Some("orion")));
        add("12/25 04:00:00 [HostStateManager] Host activate: Quitting\n");
        assert_eq!(log.look(), is(false, None));
        std::fs::remove_file(&path).unwrap();
    }
}
