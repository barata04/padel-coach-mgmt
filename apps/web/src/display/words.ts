// The TV's own few words in PT and EN, in plain TypeScript to stay in budget (as the overlay).
export interface TvWords {
  readonly live: string;
  readonly final: string;
  readonly notStarted: string;
  /** "{time}" is filled in. */
  readonly startsAt: string;
  readonly reconnecting: string;
  readonly notLive: string;
  readonly golden: string;
  readonly star: string;
  readonly match: string;
  readonly set: string;
  readonly break: string;
  readonly changeEnds: string;
  readonly stats: string;
  readonly pointsWon: string;
  readonly serveWon: string;
  readonly breaks: string;
  readonly longestRun: string;
  readonly winners: string;
  readonly errors: string;
  readonly serving: string;
  readonly onCourt: string;
  /** "{name}" is filled in. */
  readonly court: string;
  readonly upNext: string;
  readonly standings: string;
  /** "{name}" is filled in. */
  readonly group: string;
  readonly leaderboard: string;
  readonly champion: string;
  readonly noLive: string;
  readonly follow: string;
  readonly played: string;
  readonly won: string;
  readonly points: string;
  readonly player: string;
  readonly pair: string;
  /** "{n}" and "{m}" are filled in. */
  readonly page: string;
}

export const TV_WORDS: Record<"pt" | "en", TvWords> = {
  en: {
    live: "Live",
    final: "Final",
    notStarted: "Not started",
    startsAt: "Starts at {time}",
    reconnecting: "Reconnecting",
    notLive: "This link isn't live",
    golden: "Golden point",
    star: "Star point",
    match: "Match point",
    set: "Set point",
    break: "Break point",
    changeEnds: "Change of ends",
    stats: "Match stats",
    pointsWon: "Points won",
    serveWon: "Points won on serve",
    breaks: "Break points won",
    longestRun: "Longest run",
    winners: "Winners",
    errors: "Errors",
    serving: "Serving",
    onCourt: "On court",
    court: "Court {name}",
    upNext: "Up next",
    standings: "Standings",
    group: "Group {name}",
    leaderboard: "Leaderboard",
    champion: "Champion",
    noLive: "No matches on court right now",
    follow: "Follow on your phone",
    played: "P",
    won: "W",
    points: "Pts",
    player: "Player",
    pair: "Pair",
    page: "{n} of {m}",
  },
  pt: {
    live: "Em direto",
    final: "Final",
    notStarted: "Por começar",
    startsAt: "Começa às {time}",
    reconnecting: "A religar",
    notLive: "Esta ligação não está ativa",
    golden: "Ponto de ouro",
    star: "Star point",
    match: "Match point",
    set: "Set point",
    break: "Break point",
    changeEnds: "Troca de campo",
    stats: "Estatísticas do jogo",
    pointsWon: "Pontos ganhos",
    serveWon: "Pontos ganhos no serviço",
    breaks: "Break points ganhos",
    longestRun: "Maior série",
    winners: "Winners",
    errors: "Erros",
    serving: "No serviço",
    onCourt: "Em campo",
    court: "Campo {name}",
    upNext: "A seguir",
    standings: "Classificação",
    group: "Grupo {name}",
    leaderboard: "Classificação",
    champion: "Vencedor",
    noLive: "Nenhum jogo em campo agora",
    follow: "Siga no telemóvel",
    played: "J",
    won: "V",
    points: "Pts",
    player: "Jogador",
    pair: "Dupla",
    page: "{n} de {m}",
  },
};
