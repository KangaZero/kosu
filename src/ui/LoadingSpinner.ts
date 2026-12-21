import { Graphics } from "pixi.js";
import { Colors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

/** Time for the arc's sweep to grow and shrink back once, ms. */
const SWEEP_PERIOD = 1200;
/** Arc length in turns: the sweep eases from the first up by the second and back each period. */
const MIN_SWEEP_TURNS = 0.25;
const SWEEP_RANGE_TURNS = 0.5;
/** Time for the arc to rotate half a turn (π radians), ms. */
const HALF_TURN_DURATION = 600;

/** lazer-style loading spinner: a rotating arc with eased sweep. */
export class LoadingSpinner extends UIComponent {
    private readonly g = new Graphics();
    private t = 0;

    constructor(
        private readonly radius: number,
        private readonly color: number = Colors.white,
        private readonly thickness = 4
    ) {
        super();
        this.addChild(this.g);
        this.resize(radius * 2, radius * 2);
        this.g.position.set(radius, radius);
        this.eventMode = "none";
        this.onFrame((dt) => this.update(dt));
    }

    update(dt: number): void {
        if (!this.visible) return;
        this.t += dt;
        const g = this.g;
        const phase = (this.t % SWEEP_PERIOD) / SWEEP_PERIOD;
        // Sweep grows then shrinks while the whole arc rotates: a cosine wave, 0 at the start, 1 halfway.
        const wave = 1 / 2 - Math.cos(phase * Math.PI * 2) / 2;
        const sweep = MIN_SWEEP_TURNS + SWEEP_RANGE_TURNS * wave;
        const start = (this.t / HALF_TURN_DURATION) * Math.PI;
        g.clear();
        g.arc(0, 0, this.radius - this.thickness / 2, start, start + sweep * Math.PI * 2);
        g.stroke({ width: this.thickness, color: this.color, cap: "round" });
    }
}
