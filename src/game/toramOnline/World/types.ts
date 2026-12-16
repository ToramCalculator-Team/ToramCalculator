// ==================== 场景配置数据 ====================

import { z } from "zod/v4";
import { TerrainDefinitionSchema } from "~/lib/terrain/terrainDefinition";
import { WorldScenarioSchema } from "./ScenarioSchema";

// 实体三维坐标类型
export interface Vec3 {
	x: number;
	y: number;
	z: number;
}

export const WorldScenarioDataSchema = z.object({
	scenario: WorldScenarioSchema,
	terrain: TerrainDefinitionSchema,
});

export type WorldScenarioData = z.output<typeof WorldScenarioDataSchema>;

export type WorldCheckpoint = {};
