import type { SettingsRow } from "@/overlays/settings/rows";
import type { IconName } from "@/ui/icons";

export interface SubsectionDef {
    title: string;
    rows: SettingsRow[];
}

export interface SectionDef {
    id: string;
    title: string;
    icon: IconName;
    subsections: SubsectionDef[];
}
