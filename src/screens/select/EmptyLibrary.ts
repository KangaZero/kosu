import { Container, Graphics, type Text, type Texture } from "pixi.js";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { Button } from "@/ui/Button";
import { brandGradient } from "@/ui/brandGradient";
import { icon } from "@/ui/icons";
import { label } from "@/ui/text";
import { KangaColors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

/** Size before the screen's first layout gives the real one (px). */
const INITIAL_WIDTH = 800;
const INITIAL_HEIGHT = 500;
/** Music icon size, and the radius and stroke width of the brand-gradient ring around it (px). */
const MUSIC_ICON_SIZE = 34;
const RING_RADIUS = 46;
const RING_WIDTH = 3;
/** Gap between the ring's bottom and the title (px). */
const RING_TITLE_GAP = 26;
/** Distance from the title's top to the body text's top (px). */
const TITLE_BODY_SPACING = 48;
/** Gap between the body text and the buttons (px). */
const BODY_BUTTONS_GAP = 30;
/** Size of the "Browse beatmaps" and "Import .osz" buttons (px). */
const BUTTON_WIDTH = 260;
const BUTTON_HEIGHT = 54;
/** Width beyond both buttons and their gap needed to place them side by side instead of stacked (px). */
const SIDE_BY_SIDE_MARGIN = 40;
/** Gap between the buttons when stacked (px). */
const STACKED_BUTTON_GAP = 12;
/** Gap between the buttons and the drag-and-drop hint's centre line (px). */
const BUTTONS_HINT_GAP = 30;
/** Hint row: icon size, and the text's indent past the row's left edge (px). */
const HINT_ICON_SIZE = 14;
const HINT_TEXT_INDENT = 22;
/** Content height counted below the hint's centre line (px). */
const HINT_BOTTOM_EXTENT = 12;
/** Space kept around the content when it scales down to fit (px). */
const VIEWPORT_MARGIN = 20;
/** Narrowest content width assumed when fitting it to the viewport (px). */
const MIN_CONTENT_WIDTH = 540;

/**
 * Shown instead of the carousel while the library has no beatmaps (every
 * new player starts here): where to get maps, as two big buttons, plus
 * the drag-and-drop hint.
 */
export class EmptyLibraryState extends UIComponent {
    readonly browse: Button;
    readonly importFiles: Button;
    private readonly content = new Container();
    private readonly ring = new Graphics();
    private readonly glyph: Text;
    private readonly title: Text;
    private readonly body: Text;
    private readonly hint: Text;
    private readonly hintIcon: Text;

    constructor(driftTexture: Texture) {
        super();
        this.glyph = icon("music", MUSIC_ICON_SIZE, KangaColors.foreground);
        this.ring
            .circle(0, 0, RING_RADIUS)
            .fill(KangaColors.card)
            .stroke({ width: RING_WIDTH, fill: brandGradient("diagonal") });
        this.title = label("Your library is empty", {
            size: 32,
            weight: "700",
            align: "center",
            color: KangaColors.foreground,
        });
        this.body = label("Download beatmaps from the online listing,\nor import .osz files you already have.", {
            size: 17,
            weight: "500",
            color: KangaColors.muted,
            align: "center",
            lineHeight: 26,
        });
        this.browse = new Button("Browse beatmaps", {
            color: "brand",
            icon: "download",
            width: BUTTON_WIDTH,
            height: BUTTON_HEIGHT,
            fontSize: 18,
            driftTexture,
        });
        this.importFiles = new Button("Import .osz", {
            color: KangaColors.strokeFrom,
            icon: "fileImport",
            width: BUTTON_WIDTH,
            height: BUTTON_HEIGHT,
            fontSize: 18,
            driftTexture,
        });
        this.hintIcon = icon("upload", HINT_ICON_SIZE, KangaColors.muted);
        this.hint = label("Tip: drag and drop .osz files anywhere onto this window to import them.", {
            size: 14,
            weight: "500",
            color: KangaColors.muted,
        });
        for (const t of [this.title, this.body]) t.anchor.set(ANCHOR_CENTRE, 0);
        this.hint.anchor.set(0, ANCHOR_CENTRE);
        this.content.addChild(
            this.ring,
            this.glyph,
            this.title,
            this.body,
            this.browse,
            this.importFiles,
            this.hintIcon,
            this.hint
        );
        this.addChild(this.content);
        this.eventMode = "passive";
        this.resize(INITIAL_WIDTH, INITIAL_HEIGHT);
    }

    protected override onResize(w: number, h: number): void {
        // Content is laid out around x = 0 and centred vertically.
        let y = RING_RADIUS;
        this.ring.position.set(0, y);
        this.glyph.position.set(0, y);
        y += RING_RADIUS + RING_TITLE_GAP;
        this.title.position.set(0, y);
        y += TITLE_BODY_SPACING;
        this.body.position.set(0, y);
        y += this.body.height + BODY_BUTTONS_GAP;
        const gap = 16;
        const side = w >= 2 * BUTTON_WIDTH + gap + SIDE_BY_SIDE_MARGIN;
        if (side) {
            this.browse.position.set(-BUTTON_WIDTH - gap / 2, y);
            this.importFiles.position.set(gap / 2, y);
            y += BUTTON_HEIGHT;
        } else {
            this.browse.position.set(-BUTTON_WIDTH / 2, y);
            this.importFiles.position.set(-BUTTON_WIDTH / 2, y + BUTTON_HEIGHT + STACKED_BUTTON_GAP);
            y += BUTTON_HEIGHT * 2 + STACKED_BUTTON_GAP;
        }
        y += BUTTONS_HINT_GAP;
        const hintW = this.hint.width + HINT_TEXT_INDENT;
        this.hintIcon.position.set(-hintW / 2 + HINT_ICON_SIZE / 2, y);
        this.hint.position.set(-hintW / 2 + HINT_TEXT_INDENT, y);
        y += HINT_BOTTOM_EXTENT;
        const scale = Math.min(
            1,
            (h - VIEWPORT_MARGIN) / y,
            (w - VIEWPORT_MARGIN) / Math.max(hintW, MIN_CONTENT_WIDTH)
        );
        this.content.scale.set(scale);
        this.content.position.set(Math.round(w / 2), Math.round((h - y * scale) / 2));
    }
}
