/**
 * The toolbar user chip's menu (lazer's toolbar user button opens a menu
 * too): view the profile, play as another local user, or add one.
 */
import type { Game } from "@/app/Game";
import { PLAYER_NAME_MAX, validatePlayerName } from "@/storage/profile";
import { findUserByName, MAX_USERS, type UserRecord, userErrorMessage } from "@/storage/users";
import { MENU_SPACER, type MenuEntry } from "@/ui/ContextMenu";

/**
 * How many characters the name field accepts: twice the limit, like the
 * profile editor's, so an over-long name shows its error instead of being cut.
 */
const NAME_FIELD_MAX_LENGTH = PLAYER_NAME_MAX * 2;

/** The menu's entries, built fresh each time it opens. The current user is highlighted. */
export function userMenuEntries(game: Game): MenuEntry[] {
    const { profile } = game;
    const currentId = profile.current.value?.id;
    const users = profile.users.value;
    const userRows: MenuEntry[] = users.map((user) => ({
        text: user.name,
        type: user.id === currentId ? "highlighted" : "standard",
        action: () => void switchUser(game, user),
    }));
    return [
        { text: "View profile", action: () => game.profileOverlay.show() },
        MENU_SPACER,
        ...userRows,
        MENU_SPACER,
        { text: "Add user…", disabled: users.length >= MAX_USERS, action: () => void addUser(game) },
    ];
}

async function switchUser(game: Game, user: UserRecord): Promise<void> {
    if (user.id === game.profile.current.value?.id) return;
    const result = await game.profile.switchTo(user.id);
    if (result.ok) game.notifications.success(`Playing as ${result.value.name}.`);
    else game.notifications.error(userErrorMessage(result.error));
}

/** Ask for a name, then create that user and switch to them. */
async function addUser(game: Game): Promise<void> {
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
