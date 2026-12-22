import { Graphics, type Text } from "pixi.js";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import type { Grade } from "@/storage/ScoreStore";
import { label } from "@/ui/text";
import { Colors, gradeColor, gradeLabel, gradeTextColor } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

/** The label's size as a fraction of the pill's height. */
const LABEL_SIZE_FRACTION = 0.62;

/** A grade as a rounded pill in its colour (the leaderboard row's badge, unskinned). */
export class GradePill extends UIComponent {
    private readonly fill = new Graphics();
    private readonly caption: Text;
    private grade: Grade;

    constructor(grade: Grade, width: number, height: number) {
        super();
        this.grade = grade;
        this.caption = label("", {
            size: Math.round(height * LABEL_SIZE_FRACTION),
            weight: "800",
            italic: true,
            color: Colors.white,
        });
        this.caption.anchor.set(ANCHOR_CENTRE);
        this.addChild(this.fill, this.caption);
        this.eventMode = "none";
        this.resize(width, height);
    }

    setGrade(grade: Grade): void {
        if (grade === this.grade) return;
        this.grade = grade;
        this.relayout();
    }

    protected override onResize(width: number, height: number): void {
        this.fill
            .clear()
            .roundRect(0, 0, width, height, height / 2)
            .fill(gradeColor(this.grade));
        this.caption.text = gradeLabel(this.grade);
        this.caption.tint = gradeTextColor(this.grade);
        this.caption.position.set(width / 2, height / 2);
    }
}
