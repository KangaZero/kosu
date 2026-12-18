/** osu!'s ranked-status codes (the `approved` field of osu!api v1 and the mirrors). */
export const RankStatus = {
    /** Not an osu! code: a set known only from the local library. */
    Unknown: -3,
    Graveyard: -2,
    Wip: -1,
    Pending: 0,
    Ranked: 1,
    Approved: 2,
    Qualified: 3,
    Loved: 4,
} as const;
