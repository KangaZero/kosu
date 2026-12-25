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

/** A ranked status by name: the one key the pill's colours (theme) and its words (dictionary) share. */
export type RankStatusName =
    "loved" | "qualified" | "approved" | "ranked" | "pending" | "wip" | "graveyard" | "unknown";

/** Names a mirror's `approved` code; codes kosu doesn't know are "unknown". */
export function rankStatusName(approved: number): RankStatusName {
    switch (approved) {
        case RankStatus.Loved:
            return "loved";
        case RankStatus.Qualified:
            return "qualified";
        case RankStatus.Approved:
            return "approved";
        case RankStatus.Ranked:
            return "ranked";
        case RankStatus.Pending:
            return "pending";
        case RankStatus.Wip:
            return "wip";
        case RankStatus.Graveyard:
            return "graveyard";
        default:
            return "unknown";
    }
}
