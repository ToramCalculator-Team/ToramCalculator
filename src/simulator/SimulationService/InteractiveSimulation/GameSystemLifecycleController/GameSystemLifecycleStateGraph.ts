/** 游戏系统运行生命周期的共享状态转换定义。 */
export const GameSystemLifecycleStateGraph = {
	Stopped: {
		on: {
			start: {
				target: "Running",
			},
		},
	},
	Running: {
		on: {
			pause: {
				target: "Paused",
			},
			stop: {
				target: "Stopped",
			},
		},
	},
	Paused: {
		on: {
			resume: {
				target: "Running",
			},
			stop: {
				target: "Stopped",
			},
		},
	},
} as const;
