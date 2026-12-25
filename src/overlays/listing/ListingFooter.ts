import { Container, type Text } from "pixi.js";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { strings } from "@/localisation";
import { Button } from "@/ui/Button";
import { type IconName, Icons, icon } from "@/ui/icons";
import { LoadingSpinner } from "@/ui/LoadingSpinner";
import { label } from "@/ui/text";
import { KangaColors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

/** Loading spinner radius and stroke width, px. */
const SPINNER_RADIUS = 18;
const SPINNER_THICKNESS = 4;
/** Spinner top, px: lower while the first page loads, near the grid while loading more. */
const INITIAL_SPINNER_TOP = 80;
const SPINNER_TOP = 26;
/** Font size of the error / empty-results glyph, px. */
const NOTICE_ICON_SIZE = 34;
/** Error / empty-results notice, px from the footer top: glyph centre, then the tops of the message, detail and Retry button. */
const GLYPH_CENTRE_Y = 50;
const MESSAGE_TOP = 82;
const DETAIL_TOP = 110;
const RETRY_TOP = 142;
/** Height the footer asks for below the grid in each state, px. */
const INITIAL_LOADING_HEIGHT = 220;
const LOADING_HEIGHT = 90;
const ERROR_HEIGHT = 210;
const EMPTY_HEIGHT = 200;
const IDLE_HEIGHT = 30;

export type FooterState =
    | { kind: "none" }
    | { kind: "loading"; initial: boolean }
    | { kind: "error"; message: string }
    | { kind: "empty"; icon: IconName; message: string; detail?: string };

/**
 * Below the grid: the loading spinner (big while the first page loads),
 * an error with a Retry button, or the empty-results message.
 */
export class ListingFooter extends UIComponent {
    private readonly spinner = new LoadingSpinner(SPINNER_RADIUS, SPINNER_THICKNESS);
    private readonly notice = new Container();
    private readonly glyph: Text;
    private readonly message: Text;
    private readonly detail: Text;
    private readonly retry: Button;
    private state: FooterState = { kind: "none" };
    onRetry: (() => void) | null = null;

    constructor() {
        super();
        this.glyph = icon("search", NOTICE_ICON_SIZE, KangaColors.muted);
        this.message = label("", { size: 18, weight: "600", align: "center", color: KangaColors.foreground });
        this.message.anchor.set(ANCHOR_CENTRE, 0);
        this.detail = label("", { size: 13, weight: "500", color: KangaColors.muted, align: "center" });
        this.detail.anchor.set(ANCHOR_CENTRE, 0);
        this.retry = new Button(strings().listing.footer.retry, {
            color: KangaColors.strokeFrom,
            width: 120,
            height: 36,
            fontSize: 14,
        });
        this.retry.onActivate = () => this.onRetry?.();
        this.notice.addChild(this.glyph, this.message, this.detail, this.retry);
        this.addChild(this.spinner, this.notice);
        this.eventMode = "passive";
        this.setState({ kind: "none" });
    }

    setState(state: FooterState): void {
        this.state = state;
        this.spinner.visible = state.kind === "loading";
        this.notice.visible = state.kind === "error" || state.kind === "empty";
        if (state.kind === "error") {
            const footer = strings().listing.footer;
            this.glyph.text = Icons.warning;
            this.message.text = footer.loadFailed;
            this.detail.text = footer.loadFailedDetail(state.message);
        } else if (state.kind === "empty") {
            this.glyph.text = Icons[state.icon];
            this.message.text = state.message;
            this.detail.text = state.detail ?? "";
        }
        this.retry.visible = state.kind === "error";
        this.relayout();
    }

    /** Space the footer needs below the grid. */
    get preferredHeight(): number {
        switch (this.state.kind) {
            case "loading":
                return this.state.initial ? INITIAL_LOADING_HEIGHT : LOADING_HEIGHT;
            case "error":
                return ERROR_HEIGHT;
            case "empty":
                return EMPTY_HEIGHT;
            default:
                return IDLE_HEIGHT;
        }
    }

    protected override onResize(w: number): void {
        const cx = w / 2;
        const initial = this.state.kind === "loading" && this.state.initial;
        this.spinner.position.set(cx - this.spinner.w / 2, initial ? INITIAL_SPINNER_TOP : SPINNER_TOP);
        this.glyph.position.set(cx, GLYPH_CENTRE_Y);
        this.message.position.set(cx, MESSAGE_TOP);
        this.detail.position.set(cx, DETAIL_TOP);
        this.retry.position.set(cx - this.retry.w / 2, RETRY_TOP);
    }
}
