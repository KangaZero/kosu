/**
 * What the toolbar's user card does with local users: play as another one,
 * or add one (asked for by name, then switched to).
 */
import type { Game } from "@/app/Game";
import { PLAYER_NAME_MAX, validatePlayerName } from "@/storage/profile";
import { findUserByName, type UserRecord, userErrorMessage } from "@/storage/users";

/**
 * How many characters the name field accepts: twice the limit, like the
 * profile editor's, so an over-long name shows its error instead of being cut.
 */
export const NAME_FIELD_MAX_LENGTH = PLAYER_NAME_MAX * 2;

/** Play as another local user (nothing when they already are the current one). */
export async function switchUser(game: Game, user: UserRecord): Promise<void> {
    if (user.id === game.profile.current.value?.id) return;
    const result = await game.profile.switchTo(user.id);
    if (result.ok) game.notifications.success(`Playing as ${result.value.name}.`);
    else game.notifications.error(userErrorMessage(result.error));
}

/** Ask for a name, then create that user and switch to them. */
export async function addUser(game: Game): Promise<void> {
    const { profile } = game;
    await game.dialog.prompt({
        title: "Add a user",
        text: "Everyone on this browser shares its beatmaps, skins and settings. Each user has their own scores, plays and picture.",
        confirmText: "Add and switch",
        icon: "user",
        initial: "",
        placeholder: "Name",
        maxLength: NAME_FIELD_MAX_LENGTH,
        validate: (raw) => {
            const check = validatePlayerName(raw);
            if (!check.ok) return check.error;
            const taken = findUserByName(check.name, profile.users.value, null);
            return taken ? userErrorMessage({ code: "name-taken", name: check.name, takenBy: taken.id }) : null;
        },
        submit: async (raw) => {
            const created = await profile.create(raw);
            if (!created.ok) return userErrorMessage(created.error);
            const switched = await profile.switchTo(created.value.id);
            if (!switched.ok) return userErrorMessage(switched.error);
            game.notifications.success(`Added ${created.value.name}. You're playing as them now.`);
            return null;
        },
    });
}
