// Game content. Crews come from the Shadowrun-themed roster (stats in the reference game's balance);
// gear, venues and other text are original.

// Stat keys shared by crews, gear mods and venue mods.
export const STATS = [
  'attack', 'armor', 'stealth', 'perception',
  'hustle', 'muscle', 'recover', 'sway', 'tinker',
  'brawn', 'blades', 'firearms', 'brawl', 'discipline',
];

export const STAT_LABELS = {
  attack: 'Attack', armor: 'Armor', stealth: 'Stealth', perception: 'Perception',
  hustle: 'Hustle', muscle: 'Muscle', recover: 'Recover', sway: 'Sway', tinker: 'Tinker',
  brawn: 'Brawn', blades: 'Blades', firearms: 'Firearms', brawl: 'Brawl', discipline: 'Discipline',
};

const S = (o) => Object.fromEntries(STATS.map((k) => [k, o[k] ?? 0]));

// cost: hire price, upkeep: per turn (negative = earns), tech: max gear tech.
function crew(id, name, blurb, cost, upkeep, tech, stats) {
  return { id, name, blurb, cost, upkeep, tech, base: S(stats) };
}

export const CREWS = [
  crew('prime-runners', 'Prime Runners', 'Your own crew. Loyal, frosty, and they never sell you out to a Johnson.', 0, 0, 7,
    { attack: 1, armor: 1, stealth: 10, perception: 10, hustle: 1, muscle: 1 }),
  crew('sinless-squatters', 'SINless Squatters', 'No SIN, no skills, no clue. They\'ll work for a soyburger and a dry corner.', 0, 0, 1,
    { stealth: 5, perception: 5, muscle: -1, sway: -1 }),
  crew('universal-brotherhood', 'Universal Brotherhood', 'Free soykaf, warm smiles, universal love. Pay no attention to the humming.', 1, 0, 0,
    { attack: -3, stealth: 10, perception: 7, muscle: 1, sway: 1 }),
  crew('free-spirit-fanclub', 'Free Spirit Fanclub', 'They worship some obscure free spirit from the metaplanes, but who cares?', 1, 0, 2,
    { stealth: 10, perception: 7, hustle: 1 }),
  crew('kamikaze-burnouts', 'Kamikaze Burnouts', 'Jacked on kamikaze and cortex bombs. Point \'em at the target and duck!', 3, 0, 9,
    { attack: 9, stealth: 1, perception: 10, recover: -6, tinker: -3 }),
  crew('underground-orks', 'Underground Orks', 'Orks from the tunnels under Seattle. They know every sewer and smell like it.', 1, 1, 2,
    { attack: 2, armor: 2, stealth: 9, perception: 7, brawn: 1 }),
  crew('chipheads', 'Chipheads', 'BTL junkies who\'d sell you out for one more slot of somebody else\'s dreams.', 1, 1, 3,
    { attack: 1, armor: 1, stealth: 7, perception: 7, sway: 1 }),
  crew('star-snitches', 'Star Snitches', 'Sleazy informants who sell drek to Lone Star and anyone else with a credstick.', 1, 1, 2,
    { attack: 1, armor: 3, stealth: 8, perception: 8, hustle: 1, muscle: -1 }),
  crew('ghoul-sideshow', 'Ghoul Sideshow', 'Infected freaks from a Barrens carny. Hard to kill, harder to look at.', 1, 1, 1,
    { attack: -2, armor: 1, stealth: 8, perception: 8, recover: 9 }),
  crew('chip-couriers', 'Chip Couriers', 'They run hot data across the sprawl in their skulls. Fast, paranoid, alive.', 1, 1, 2,
    { attack: 1, armor: 1, stealth: 7, perception: 10, hustle: 1 }),
  crew('barrens-jackals', 'Barrens Jackals', 'Scrappy ork pups who bark loud, rumble hard, and play dead when the Star shows.', 2, 1, 3,
    { attack: 3, armor: 1, stealth: 6, perception: 10, tinker: -1, firearms: 1 }),
  crew('salish-poachers', 'Salish Poachers', 'Backwoods boys who drink and shoot paracritters... usually at the same time.', 2, 1, 4,
    { attack: 2, armor: 2, stealth: 8, perception: 9, firearms: 2 }),
  crew('halloweeners', 'Halloweeners', 'Painted faces, burning cars, zero impulse control. Every night is Halloween.', 3, 1, 4,
    { armor: 1, stealth: 9, perception: 7, hustle: 3 }),
  crew('road-trolls', 'Road Trolls', 'Ornery troll go-gangers who love busting up elves and corp brats on the 5.', 3, 1, 2,
    { attack: 3, armor: 4, stealth: 7, perception: 6, sway: 1, brawn: 2 }),
  crew('mafia-leg-breakers', 'Mafia Leg-Breakers', 'Mob muscle. They fix problems, usually by putting a hammer upside a head.', 2, 2, 2,
    { attack: 1, armor: 3, stealth: 5, perception: 7, sway: 2, brawn: 2 }),
  crew('wiccan-coven', 'Wiccan Coven', 'Street witches who heal with herbs, crystals and mana drawn from old leylines.', 2, 2, 5,
    { armor: 4, stealth: 7, perception: 10, recover: 4, sway: -1, tinker: 1 }),
  crew('goblinized-thugs', 'Goblinized Thugs', '"Trog? Say it again, breeder. Say it again an\' see what happens."', 3, 2, 3,
    { armor: 1, stealth: 7, perception: 6, muscle: -2, recover: 5, sway: 1, brawn: 4 }),
  crew('seoulpa-ring', 'Seoulpa Ring', 'Linked cells of Korean mobsters. Cross one ring and every ring comes for you.', 3, 2, 5,
    { attack: 2, armor: 3, stealth: 6, perception: 6, sway: 3, brawn: 3, blades: -2 }),
  crew('skull-smashers', 'Skull Smashers', 'Trolls with stop signs and bad tempers. Their club versus your skull. You lose.', 3, 2, 3,
    { attack: 1, armor: 2, stealth: 7, perception: 5, hustle: 2, brawn: 2 }),
  crew('fixer-network', 'Fixer Network', 'Every deal needs a fixer, and every fixer needs a fixer. Endless cuts.', 3, 2, 5,
    { attack: 2, armor: 2, stealth: 8, perception: 8, muscle: 2, sway: 2 }),
  crew('street-fences', 'Street Fences', 'They\'d sell their own mother\'s cyberware, still warm, for an extra nuyen.', 3, 2, 4,
    { attack: 1, armor: 3, stealth: 5, perception: 10, muscle: 1, sway: 3 }),
  crew('wolf-totem-pack', 'Wolf Totem Pack', 'Tribal shamans of Wolf. They hunt as one pack, guided by the spirits.', 4, 2, 3,
    { attack: 4, armor: 3, stealth: 10, perception: 7, hustle: 1, recover: 2, brawn: 3, firearms: -3 }),
  crew('puyallup-punks', 'Puyallup Punks', 'Barrens wannabes with cheap Streetline pistols and big dreams. Still small time.', 4, 2, 5,
    { attack: 3, armor: 3, stealth: 7, perception: 7, hustle: 1, firearms: 2 }),
  crew('razorboys', 'Razorboys', 'Chromed alley lurkers with cyberspurs who slice up the weak after dark.', 4, 2, 6,
    { attack: 3, armor: 3, stealth: 9, perception: 9, muscle: 1, blades: 4, firearms: -4 }),
  crew('dwarf-tunnel-crew', 'Dwarf Tunnel Crew', 'Union dwarves. One digs while five supervise. Overtime is time and a half.', 4, 2, 6,
    { attack: 2, armor: 3, stealth: 6, perception: 7, hustle: 2, muscle: 1, brawn: 3 }),
  crew('trid-ninja-extras', 'Trid Ninja Extras', 'Wannabe ninjas waiting for a role in a trid action flick. Still waiting...', 5, 2, 5,
    { attack: 2, armor: 3, stealth: 10, perception: 8, recover: 2, blades: 1, brawl: 3 }),
  crew('bioware-meatheads', 'Bioware Meatheads', 'Muscle augmentation, no brain augmentation. Paper bags are still a mystery.', 5, 2, 1,
    { attack: 3, armor: 2, stealth: 3, perception: 7, recover: 1, sway: 2, tinker: -5, brawn: 5, blades: -2 }),
  crew('extracted-eggheads', 'Extracted Eggheads', 'Corp researchers you snatched in an extraction. Keep \'em happy, they invent.', 6, 2, 10,
    { attack: -3, armor: 1, stealth: 7, perception: 10, hustle: 1, tinker: 4, firearms: 3 }),
  crew('ex-lone-star-cops', 'Ex-Lone Star Cops', 'Busted off the force. They\'ll still serve and protect, for anyone who pays.', 4, 3, 5,
    { attack: 2, armor: 4, stealth: 9, perception: 9, hustle: 2, muscle: 2, firearms: 4 }),
  crew('toxic-shamans', 'Toxic Shamans', 'They love nature, especially when it\'s poisoned, mutated and screaming.', 4, 3, 8,
    { armor: 3, stealth: 10, perception: 12, hustle: 3, muscle: 1, recover: 3 }),
  crew('laid-off-wageslaves', 'Laid-Off Wageslaves', 'The corp downsized them and cancelled their SINs. Now they own Ares Predators.', 4, 3, 4,
    { armor: 1, stealth: 7, perception: 8, hustle: 1, tinker: -3, firearms: 6 }),
  crew('chromed-psychos', 'Chromed Psychos', '"heh heh heh... essence? who needs it?"', 4, 3, 7,
    { attack: 5, armor: 1, stealth: 5, perception: 7, hustle: 3, recover: 1, tinker: 1 }),
  crew('otaku', 'Otaku', 'Teen Matrix prodigies with attitude. Slap \'em when they jack in too long.', 5, 3, 9,
    { attack: -2, armor: 1, stealth: 10, perception: 9, hustle: 2, muscle: 2, tinker: 2 }),
  crew('junkyard-cyborgs', 'Junkyard Cyborgs', 'Half-dead chrome horrors that terrorize scrap yards for spare parts.', 5, 3, 6,
    { attack: 3, armor: 5, stealth: 5, perception: 8, hustle: 3, recover: 1, brawn: 3 }),
  crew('the-faces', 'The Faces', 'Silver-tongued elves with a hundred fake SINs and a smile for every Johnson.', 5, 3, 6,
    { attack: 1, armor: 1, stealth: 10, perception: 9, hustle: 2, muscle: 5, sway: 3 }),
  crew('astral-oracles', 'Astral Oracles', 'Diviners who read the astral tides. Half the Barrens obeys their prophecies.', 5, 3, 3,
    { attack: -1, armor: 1, stealth: 10, perception: 12, hustle: 4, muscle: 2, recover: 2, sway: 4 }),
  crew('razorgirl-sisterhood', 'Razorgirl Sisterhood', 'Sister clan to the Blade Brotherhood. Chromed razorgirls, slice masters.', 6, 3, 8,
    { attack: 1, armor: 4, stealth: 7, perception: 9, sway: 2, blades: 6, firearms: -2 }),
  crew('red-dragon-triad', 'Red Dragon Triad', 'Ancient Hong Kong triad whose true masters may be actual dragons.', 7, 3, 6,
    { attack: 4, armor: 5, stealth: 9, perception: 8, hustle: 2, recover: 2, blades: 4, brawl: 2 }),
  crew('blade-brotherhood', 'Blade Brotherhood', 'Street samurai sworn to bushido. Initiates carve their initials in each other.', 7, 3, 8,
    { attack: 1, armor: 5, stealth: 8, perception: 8, sway: 1, blades: 7, firearms: -3 }),
  crew('smartlink-snipers', 'Smartlink Snipers', 'Smartlinked killers with Barrett rifles. Targets never hear the shot.', 6, 4, 8,
    { attack: 1, armor: 5, stealth: 11, perception: 11, hustle: -2, muscle: -3, sway: -2, firearms: 8 }),
  crew('desert-wars-veterans', 'Desert Wars Veterans', 'Mercs fresh from the corp-sponsored war games. Brutal, chromed, on the clock.', 6, 4, 10,
    { attack: 2, armor: 5, stealth: 5, perception: 8, muscle: 3, firearms: 3 }),
  crew('shinobi-adepts', 'Shinobi Adepts', 'Magically gifted killers who walk unseen. Beware the shadows, chummer...', 6, 4, 5,
    { attack: 3, armor: 4, stealth: 13, perception: 8, hustle: 1, brawn: 1, blades: 3, brawl: 5 }),
  crew('technomancers', 'Technomancers', 'Living nodes who touch the Matrix with their minds. Jacked and ready to burn.', 6, 4, 10,
    { attack: 3, armor: 4, stealth: 8, perception: 8, sway: 1, tinker: 2, firearms: 2 }),
  crew('trid-news-jackals', 'Trid News Jackals', 'Trideo newscasters. The most hated metas in the sprawl. Pure evil.', 6, 4, 8,
    { attack: 1, armor: 2, stealth: 5, perception: 11, hustle: 4, muscle: 1, sway: 4 }),
  crew('thermal-ghosts', 'Thermal Ghosts', 'Gene-tweaked killers with no heat signature. Thermo shows nothing. Then death.', 7, 4, 7,
    { attack: 4, armor: 5, stealth: 11, perception: 8, hustle: 1, muscle: 3, recover: 2, brawn: 1, blades: 5, brawl: 1 }),
  crew('yakuza-bakuto', 'Yakuza Bakuto', 'Gambling is in the blood. The Yakuza will fix any line, any score, any fight.', 7, 4, 9,
    { armor: 3, stealth: 9, perception: 7, hustle: 6, muscle: 2, sway: 2, blades: 1, firearms: 3 }),
  crew('red-hot-nukes', 'Red Hot Nukes', '"This sprawl\'s goin\' down in flames!! Burn, chummer, burn!!"', 7, 4, 7,
    { attack: 3, armor: 4, stealth: 6, perception: 8, hustle: 3, recover: -1, sway: 1, firearms: 6 }),
  crew('way-of-the-warrior', 'Way Of The Warrior', 'Adept monks. No chrome, all chi. Among the few who meddle in world events.', 8, 4, 0,
    { armor: 10, stealth: 10, perception: 10, hustle: 1, muscle: 1, recover: 3, sway: 1, brawl: 11 }),
  crew('salamander-burn-team', 'Salamander Burn Team', 'Assault cleaners. Evidence? Fire spirits and napalm don\'t leave any.', 8, 4, 8,
    { attack: 4, armor: 4, stealth: 7, perception: 10, hustle: 2, sway: 3, blades: 2, firearms: 4 }),
  crew('saeder-krupp-raiders', 'Saeder-Krupp Raiders', 'Lofwyr\'s takeover squad. They buy rivals and gut them (see Trid News Jackals).', 7, 5, 9,
    { armor: 1, stealth: 8, perception: 8, hustle: 5, muscle: 5, sway: 6 }),
  crew('ares-firewatch', 'Ares Firewatch', 'Ares\' elite strike team. They storm in with heavy armor and lasers. Krakow!', 8, 5, 9,
    { attack: 6, armor: 4, stealth: 6, perception: 9, hustle: 4, muscle: 2, firearms: 2 }),
  crew('blueprint-brokers', 'Blueprint Brokers', 'Data brokers who know every building, every guard, every blind spot in town.', 8, 5, 9,
    { attack: 2, armor: 3, stealth: 7, perception: 8, muscle: 1, sway: 9 }),
  crew('skiptracers', 'Skiptracers', 'Bounty hunters with astral trackers. Among the few who can find Shinobi Adepts.', 8, 5, 8,
    { attack: 3, armor: 4, stealth: 8, perception: 13, recover: 3, sway: 2, brawn: 2, firearms: 4 }),
  crew('pain-aaa', 'Pain, AAA', 'An extraterritorial megacorp specializing in hurting others... and loving it!', 9, 5, 10,
    { attack: 4, armor: 5, stealth: 9, perception: 8, muscle: 3, sway: 4, brawn: 3 }),
  crew('way-of-the-artist', 'Way Of The Artist', '"We seek only perfection. We mean you no harm... unless you get in the Way."', 9, 5, 0,
    { armor: 11, stealth: 10, perception: 10, recover: 4, sway: 1, discipline: 10 }),
  crew('cyberzombie-cadre', 'Cyberzombie Cadre', 'Zero-essence bodies held together by blood magic. Still coping with no soul.', 9, 5, 10,
    { attack: 4, armor: 4, stealth: 7, perception: 9, hustle: 1, muscle: -3, sway: 5, tinker: 3, brawn: 6 }),
  crew('surge-changelings', 'SURGE Changelings', 'Twisted by Halley\'s Comet into anything imaginable. Changelings rule!', 10, 5, 10,
    { attack: 2, armor: 3, stealth: 12, perception: 12, hustle: 5, muscle: 5, recover: 6, sway: 2, tinker: 2, discipline: 1 }),
  crew('vampire-elders', 'Vampire Elders', 'HMHVV-infected predators who feed on the sprawl like wolves among cattle.', 10, 6, 5,
    { attack: 3, armor: 6, stealth: 11, perception: 11, hustle: 4, muscle: 4, recover: 5, sway: 6, brawn: 4, brawl: 5 }),
  crew('blood-magic-adepts', 'Blood Magic Adepts', 'Elite warrior adepts fueled by blood magic. You really don\'t want to mess.', 11, 6, 0,
    { armor: 13, stealth: 9, perception: 11, hustle: 3, recover: 3, brawn: 1, discipline: 12 }),
  crew('sons-of-sauron', 'Sons Of Sauron', 'Militant ork and troll supremacists. They thrive where the bombs go off.', 12, 7, 10,
    { attack: 7, armor: 8, stealth: 6, perception: 8, hustle: 5, muscle: 2, recover: 4, sway: 3, firearms: 5, brawl: 2 }),
  crew('urban-brawl-stars', 'Urban Brawl Stars', 'Retired Urban Brawl champs who carry their arena fury into the streets.', 5, 3, 2,
    { attack: 5, armor: 5, stealth: 3, perception: 9, hustle: 2, muscle: -2, recover: 1, sway: 1, tinker: -2, brawn: 3, blades: 5, brawl: 1 }),
  crew('winternight-zealots', 'Winternight Zealots', 'Brainwashed doomsday cultists out to destroy all who stand against Ragnarok.', 6, 3, 6,
    { attack: 1, armor: 3, stealth: 9, perception: 9, hustle: 3, muscle: 3, recover: 1, sway: 3, tinker: 2, brawn: -1, firearms: 2 }),
  crew('way-of-the-invisible', 'Way Of The Invisible', 'Adepts who walk freely among the masses. Their true motives remain a mystery.', 7, 4, 4,
    { armor: 7, stealth: 7, perception: 10, hustle: 1, muscle: 1, recover: 2, sway: 2, tinker: -2, brawn: 2, blades: -6, firearms: -6, discipline: 8 }),
  crew('killing-hands-sect', 'Killing Hands Sect', 'Splinter adepts with one sacred purpose: to kick you in the neck!', 4, 1, 5,
    { stealth: 9, perception: 11, hustle: -6, muscle: -6, recover: -2, sway: -6, tinker: -6, brawn: -4, blades: -4, firearms: -6, brawl: 15 }),
  crew('tir-ghosts', 'Tir Ghosts', 'Elite elven peacekeepers from the Tir. They deal justice swiftly, and smugly.', 11, 6, 9,
    { attack: 6, armor: 7, stealth: 7, perception: 10, hustle: 3, muscle: 5, recover: 5, sway: 3, tinker: 1, brawn: 4, firearms: -9, brawl: -5 }),
  crew('synth-disco-elves', 'Synth-Disco Elves', 'Dance-happy elven fops trying to revive a long dead era of pain. With glitter.', 3, 1, 4,
    { attack: 1, armor: 3, stealth: 3, perception: 9, hustle: 1, recover: 1, sway: -5, brawn: 1, discipline: 1 }),
  crew('rat-shaman-leeches', 'Rat Shaman Leeches', 'Human parasites who sponge off others. They worship Rat, the great freeloader.', 3, 1, 4,
    { armor: 1, stealth: 9, perception: 10, hustle: 3, muscle: -3, sway: 2 }),
  crew('ancients', 'Ancients', 'Elven go-gangers on Rapier bikes, blazing a path in blood and green leather.', 5, 3, 6,
    { attack: 2, armor: 3, stealth: 8, perception: 9, hustle: 3, muscle: 3, sway: 3, tinker: -1, firearms: 4 }),
  crew('humanis-cleaners', 'Humanis Cleaners', 'Policlub hit squad. They \'clean up\' where other gangs fail. Bigots with guns.', 8, 5, 9,
    { attack: 5, armor: 5, stealth: 9, perception: 10, hustle: 1, recover: 1, sway: 1, brawn: 3, firearms: 5, brawl: 2 }),
  crew('zurich-orbital-bank', 'Zurich Orbital Bank', 'Invest a little nuyen and these legal bandits turn a tidy, untraceable profit.', 11, -1, 4,
    { attack: -2, armor: 1, stealth: 10, perception: 10, hustle: 3, sway: 3, brawn: -1 }),
  crew('pain-editor-freaks', 'Pain Editor Freaks', '"Was that a bullet? Felt kinda nice, actually."', 1, 1, 2,
    { attack: 1, armor: 6, stealth: 8, perception: 4, hustle: 1, recover: -3, brawn: 2 }),
  crew('dog-totem-adepts', 'Dog Totem Adepts', 'Followers of Dog. Loyal, eager, and very good at rolling over.', 2, 1, 1,
    { armor: 4, stealth: 7, perception: 10, recover: 1, discipline: 3 }),
  crew('monowhip-mistresses', 'Monowhip Mistresses', '"You\'ve been a bad chummer and need a spanking. Crack!! Bark, breeder, bark!"', 3, 1, 2,
    { attack: 2, armor: 5, stealth: 3, perception: 9, muscle: 2, sway: 1, brawn: 4, blades: -4, firearms: -3, brawl: -3 }),
  crew('ork-hammerfist-clan', 'Ork Hammerfist Clan', '"Why don\'t ya shut yer pie hole, breeder, \'fore I ram my fist down it!"', 2, 2, 0,
    { armor: 5, stealth: 7, perception: 7, muscle: -1, sway: 1, brawn: 3, brawl: 3 }),
  crew('the-spikes', 'The Spikes', 'Go-gangers on Harley Scorpions who rule I-5 with reckless fury.', 4, 3, 6,
    { attack: 2, armor: 4, stealth: 6, perception: 8, hustle: 1, sway: 2, brawn: 1, firearms: 3, brawl: 1 }),
  crew('deathrock-moshers', 'Deathrock Moshers', 'They hunger for the mosh. Their goals: slam, and beat up Synth-Disco Elves.', 3, 2, 3,
    { attack: 1, armor: 4, stealth: 5, perception: 7, hustle: 3, recover: 2, brawn: 1, brawl: 3 }),
  crew('rusted-stilettos', 'Rusted Stilettos', 'Outcasts from the great sword clans, fighting to regain some respect.', 4, 2, 5,
    { attack: 2, armor: 4, stealth: 7, perception: 8, hustle: 1, muscle: 2, recover: -1, tinker: 1, blades: 4, firearms: -3 }),
  crew('mundane-purists', 'Mundane Purists', 'Paranoid mundanes sworn to wipe out every adept and mage in the sprawl.', 5, 3, 6,
    { attack: 2, armor: 3, stealth: 7, perception: 8, hustle: 1, muscle: 2, sway: 1, firearms: 4 }),
  crew('theurgist-nuns', 'Theurgist Nuns', 'Holy warrior-mages who love to beat the bejesus out of foolish sinners.', 5, 3, 5,
    { attack: 3, armor: 4, stealth: 7, perception: 9, hustle: -5, brawn: 2, firearms: 3, brawl: 1 }),
  crew('drek-artists', 'Drek Artists', 'Simsense poets whose work is pure drek. If you hire these bums, you deserve them.', 6, 3, 4,
    { stealth: 10, perception: 5, hustle: 3, muscle: 1, sway: 1, tinker: -5 }),
  crew('t-bird-gunrunners', 'T-Bird Gunrunners', 'They fly hot Ares hardware across the Tir border. Very dangerous enemies.', 6, 3, 7,
    { attack: 1, armor: 3, stealth: 10, perception: 9, hustle: 3, muscle: -1, firearms: 6 }),
  crew('ascetic-adepts', 'Ascetic Adepts', '"Purging the body is good for the essence. We think you need purging."', 6, 3, 1,
    { armor: 8, stealth: 9, perception: 9, hustle: -3, muscle: 1, recover: 2, brawn: 4, discipline: 4 }),
  crew('evo-war-chimeras', 'Evo War Chimeras', 'Gene-spliced war critters built for the military... too bad they failed.', 6, 3, 4,
    { attack: 5, armor: 6, stealth: 2, perception: 7, hustle: -2, muscle: -2, recover: 4, sway: 2, brawn: 3 }),
  crew('trid-hero-vigilantes', 'Trid-Hero Vigilantes', 'Misguided vigilantes who think trid comics made them the sprawl\'s protectors.', 7, 4, 7,
    { attack: 5, armor: 5, stealth: 8, perception: 8, hustle: 4, muscle: -2, recover: 5, brawn: 5 }),
  crew('toxic-adepts', 'Toxic Adepts', 'Corrupted fiends who strike from the dark metaplanes to rip your sanity apart.', 8, 5, 0,
    { armor: 10, stealth: 14, perception: 9, hustle: 5, muscle: -1, recover: 2, sway: 3, brawn: 2, discipline: 7 }),
  crew('tiger-shapeshifters', 'Tiger Shapeshifters', 'Tigers who walk as men. Shapeshifters with a vicious temper.', 8, 5, 3,
    { attack: 4, armor: 8, stealth: 6, perception: 10, hustle: 2, muscle: -1, recover: 3, brawn: 1, firearms: -2, discipline: 4 }),
  crew('drone-riggers', 'Drone Riggers', 'Military riggers jacked into a swarm of drones. Machines are their meat.', 9, 6, 10,
    { attack: 4, armor: 7, stealth: 7, perception: 8, tinker: 3, brawn: 1, firearms: 1 }),
  crew('drake-hybrids', 'Drake Hybrids', 'Part dragon, part metahuman. Shunned by most, owned by somebody scaly.', 10, 5, 10,
    { attack: 3, armor: 6, stealth: 5, perception: 10, hustle: 1, recover: 3, sway: 2, tinker: 5, brawn: 2 }),
  crew('shadow-deckers', 'Shadow Deckers', 'They jack into the Matrix to cause havoc, spoof data and steal nuyen.', 15, -2, 8,
    { attack: -1, stealth: 9, perception: 14, hustle: 4, muscle: 1, sway: 2, tinker: 3, brawn: -2, blades: -1, firearms: -1, brawl: -1 }),
  crew('sin-counterfeiters', 'SIN Counterfeiters', '"Why earn nuyen when you can fab a fake SIN and a certified credstick?"', 20, -3, 9,
    { attack: 3, armor: 4, stealth: 8, perception: 8, hustle: 1, muscle: -1, sway: 2, tinker: 3, firearms: 1 }),
];

export const CREW_BY_ID = Object.fromEntries(CREWS.map((c) => [c.id, c]));
// Crews that never show up in the hire pool.
export const UNHIREABLE = new Set(['prime-runners']);

// type: melee | blade | ranged | armor | gadget. study: research points needed (0 = known).
function gear(id, name, type, price, tech, study, mods, blurb) {
  return { id, name, type, price, tech, study, mods, blurb };
}

export const GEAR = [
  // melee
  gear('rebar', 'Rebar Club', 'melee', 1, 1, 0, { attack: 1, stealth: -2, hustle: 1 }, 'A length of iron with intentions.'),
  gear('chain', 'Anchor Chain', 'melee', 4, 3, 4, { attack: 3, stealth: -5, sway: 1 }, 'Heavy, loud, persuasive.'),
  gear('sonic', 'Sonic Maul', 'melee', 12, 6, 14, { attack: 8, stealth: -6, sway: 1 }, 'Rings like a bell. So does your skull.'),
  gear('arcpike', 'Arc Pike', 'melee', 22, 9, 26, { attack: 14, stealth: -9, recover: -1, muscle: 2 }, 'Electrified harpoon on a pole.'),
  // blade
  gear('knife', 'Gutting Knife', 'blade', 1, 1, 0, { attack: 1, perception: 1, hustle: 1 }, 'Every sailor carries one.'),
  gear('machete', 'Cane Machete', 'blade', 5, 3, 6, { attack: 3 }, 'Clears brush and arguments.'),
  gear('monoblade', 'Mono Blade', 'blade', 14, 6, 16, { attack: 8, stealth: -2, recover: 1 }, 'Molecule-thin edge.'),
  gear('plasmasaber', 'Plasma Saber', 'blade', 24, 9, 28, { attack: 14, muscle: 1 }, 'A blade of trapped lightning.'),
  // ranged
  gear('revolver', 'Rust Revolver', 'ranged', 2, 2, 0, { attack: 2 }, 'Six shots, most of them work.'),
  gear('scattergun', 'Scattergun', 'ranged', 5, 3, 5, { attack: 4, stealth: -5 }, 'Point it roughly that way.'),
  gear('carbine', 'Flood Carbine', 'ranged', 9, 5, 10, { attack: 6, stealth: -4 }, 'Waterproof, mudproof, regretproof.'),
  gear('railgun', 'Rail Rifle', 'ranged', 18, 7, 20, { attack: 11, stealth: -2, perception: 1 }, 'Magnetic slugs through three walls.'),
  gear('flamer', 'Brine Flamer', 'ranged', 20, 8, 24, { attack: 12, stealth: -9, hustle: 2 }, 'Burns even on water.'),
  gear('fusioncannon', 'Fusion Lance', 'ranged', 32, 10, 34, { attack: 18, stealth: -12, muscle: 3, sway: -2 }, 'Hand-held sunrise.'),
  // armor
  gear('oilskin', 'Oilskin Coat', 'armor', 1, 1, 0, { armor: 1, muscle: 1 }, 'Keeps the rain and a little lead out.'),
  gear('padding', 'Dock Padding', 'armor', 3, 2, 3, { armor: 3, stealth: -4 }, 'Cargo foam strapped on tight.'),
  gear('kevlar', 'Kevlar Weave', 'armor', 7, 4, 6, { armor: 4, stealth: -1 }, 'Light, quiet, dependable.'),
  gear('ghostcloak', 'Ghost Cloak', 'armor', 10, 5, 12, { armor: 1, stealth: 5, hustle: 1 }, 'Bends light around the wearer.'),
  gear('platearmor', 'Hull Plate', 'armor', 14, 6, 14, { armor: 7, stealth: -8, muscle: 1 }, 'Cut from a scuttled warship.'),
  gear('servorig', 'Servo Rig', 'armor', 20, 8, 22, { armor: 9, stealth: -10, hustle: 1, muscle: 2 }, 'Powered exoskeleton. Walks through walls.'),
  gear('ionfield', 'Ion Field', 'armor', 28, 9, 30, { armor: 10, stealth: -3, firearms: -1 }, 'A shimmer that turns bullets to vapor.'),
  // gadgets
  gear('softsoles', 'Soft Soles', 'gadget', 1, 1, 0, { stealth: 1 }, 'Silent shoes.'),
  gear('flash', 'Flash Badge', 'gadget', 3, 1, 0, { sway: 1 }, 'Looks official from a distance.'),
  gear('medkit', 'Field Medkit', 'gadget', 6, 3, 4, { recover: 3 }, 'Stitches, stims and saltwater.'),
  gear('smoke', 'Smoke Pellets', 'gadget', 8, 3, 6, { stealth: 2, perception: -1 }, 'Now you see me.'),
  gear('nightlens', 'Night Lenses', 'gadget', 8, 5, 8, { perception: 2, hustle: 1 }, 'See through fog and darkness.'),
  gear('toolkit', 'Tinker Kit', 'gadget', 7, 6, 10, { tinker: 5, recover: 1 }, 'Everything a genius needs.'),
  gear('sonar', 'Pocket Sonar', 'gadget', 10, 7, 12, { perception: 4 }, 'Pings every heartbeat in the block.'),
  gear('dreadhorn', 'Dread Horn', 'gadget', 10, 7, 12, { hustle: 2, muscle: 2, sway: 2, brawn: 1 }, 'Infrasound that makes people obey.'),
  gear('stabilizer', 'Bio Stabilizer', 'gadget', 18, 8, 18, { recover: 5, brawn: 1 }, 'Keeps your heart beating, mostly.'),
];

export const GEAR_BY_ID = Object.fromEntries(GEAR.map((g) => [g.id, g]));
export const WEAPON_TYPES = new Set(['melee', 'blade', 'ranged']);
export const SLOT_OF = { melee: 'weapon', blade: 'weapon', ranged: 'weapon', armor: 'armor', gadget: 'gadget' };

// tier: which district tiers the venue appears in (higher = richer districts).
// resist: Lean-on points needed. support/heat/cash: district effects once owned.
// special: 'lab' (research up to crew tech), 'college' (research up to tech 8), 'workshop' (gear 1/3 off).
function venue(id, name, tiers, resist, support, heat, cash, mods = {}, special = null) {
  return { id, name, tiers, resist, support, heat, cash, mods, special };
}

export const VENUES = [
  venue('boxing', 'Boxing Hall', [3, 4], 7, 1, 0, 1, { brawn: 1 }),
  venue('gardens', 'Rooftop Gardens', [3, 4], 5, 1, -1, 1),
  venue('aquarium', 'Old Aquarium', [3, 4], 4, 1, -1, 0, { tinker: 1 }),
  venue('exchange', 'Tide Exchange', [3, 4], 13, 2, -2, 5, { armor: 1, perception: 2 }),
  venue('lab', 'Desal Lab', [3, 4], 12, 1, 0, -2, { recover: 1, tinker: 5 }, 'lab'),
  venue('infirmary', 'Floating Infirmary', [3, 4], 15, 4, 0, 1, { armor: 1, recover: 6 }),
  venue('towers', 'Stilt Towers', [2, 3], 9, 2, 1, 1, { sway: 1 }),
  venue('offices', 'Customs House', [2, 3], 8, 1, -1, 2, { perception: 1 }),
  venue('college', 'Tech College', [2, 3], 8, 0, 0, -1, { tinker: 2 }, 'college'),
  venue('broadcast', 'Pirate Broadcast', [2, 3], 13, 2, 1, 2, { perception: 3, sway: 1 }),
  venue('shrine', 'Drowned Shrine', [2, 3], 16, 3, -2, 2, { stealth: 1, recover: 2, sway: 2, brawl: 2 }),
  venue('tenements', 'Tenements', [1, 2], 5, 1, 0, 0, { stealth: 1, hustle: 1 }),
  venue('clinic', 'Back Clinic', [1, 2], 9, 2, 0, 0, { recover: 3 }),
  venue('arena', 'Fight Barge', [1, 2], 11, 1, 2, 3),
  venue('casino', 'Riverboat Casino', [1, 2], 14, -1, 0, 6, { stealth: 1, hustle: 1 }),
  venue('workshop', 'Salvage Works', [1], 10, 0, 0, 1, {}, 'workshop'),
  venue('dive', 'Dive Bar', [1], 10, -2, 0, 2, { stealth: 1, hustle: 3, firearms: 1 }),
  venue('smuggler', 'Smuggler Tunnels', [1], 9, 0, 0, 1, { stealth: 3, hustle: 2 }),
  venue('lot', 'Flooded Lot', [1], 4, 0, 1, 0, { hustle: 1 }),
  venue('pier', 'Rotting Pier', [1], 4, 0, 0, 1),
  venue('incinerator', 'Burn Barge', [1], 6, 1, 0, 1, { recover: 1 }),
];

export const VENUE_BY_ID = Object.fromEntries(VENUES.map((v) => [v.id, v]));
export const HQ_VENUE = venue('hq', 'Safehouse', [], 0, 0, 2, 0);

export const SCENARIOS = {
  wealth:    { name: 'Fortune',  timed: true,  blurb: 'Most cash when time runs out.' },
  territory: { name: 'Empire',   timed: true,  blurb: 'Most districts held when time runs out.' },
  favor:     { name: 'Favor',    timed: true,  blurb: 'Most public support from owned venues when time runs out.' },
  sweep:     { name: 'Sweep',    timed: true,  blurb: 'Cash + support + districts, weighted by game length.' },
  lastboss:  { name: 'Last Boss Standing', timed: false, blurb: 'Eliminate every rival boss.' },
  forty:     { name: 'Forty',    timed: false, blurb: 'First to hold 40 districts.' },
  heart:     { name: 'Heart of the Tide', timed: false, blurb: 'Hold the four central districts; 1 point each per turn. First to 40.' },
  decapitate:{ name: 'Decapitate', timed: false, blurb: 'Only your Prime Runners matter. Lose them and you are out.' },
};

export const TIME_LIMITS = [26, 52, 104, 208];
export const LENGTH_LABELS = { 26: '6 months', 52: '1 year', 104: '2 years', 208: '4 years' };
export const DIFF_LABELS = ['Pushover', 'Hustler', 'Kingpin', 'Psychopath'];

export const SWEEP_WEIGHTS = {
  26: { support: 10, district: 30 },
  52: { support: 30, district: 100 },
  104: { support: 75, district: 250 },
  208: { support: 300, district: 1000 },
};

export const BOSS_NAMES = ['You', 'Madame Kreel', 'The Ferryman', 'Iso Varga', 'Old Coin', 'Sister Hush'];
// Boss portraits (src/ui/bosses/<id>.png). Human players pick from BOSS_FACES; AI bosses get the
// robotic AI_FACES so they never take a portrait a player might want.
export const BOSS_FACES = ['fixer', 'kingpin', 'rigger', 'enforcer', 'exec', 'samurai', 'shaman', 'decker',
  'matriarch', 'ganger', 'mage', 'captain', 'smith', 'brawler', 'masked', 'don',
  'medic', 'preacher', 'diva', 'bouncer', 'patriarch', 'courier', 'sniper', 'chemist',
  'duchess', 'biker', 'witch', 'netghost', 'pitboss', 'bounty', 'monk', 'tycoon',
  'punk', 'smuggler', 'cyborg', 'ronin', 'queen', 'dealer', 'mechanic', 'oracle',
  'hitman', 'idol', 'shark', 'ghoul', 'scaled', 'drifter', 'veteran', 'prophet'];
export const AI_FACES = ['ai-chrome', 'ai-cracked', 'ai-screen', 'ai-drone', 'ai-doll', 'ai-skull'];
export const BOSS_COLORS = ['#3ee6c1', '#ff5d73', '#ffb547', '#8f7bff', '#5db4ff', '#e070ff'];
