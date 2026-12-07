import { gameRegistry } from "~/game/gameRegistry";
import { serveBatchWorker } from "~/simulator/SimulationService/BatchSimulation/BatchWorker";

// 批量模拟的 worker 文件：地址交给 SimulationService 的 batchWorkerUrl
serveBatchWorker(gameRegistry);
