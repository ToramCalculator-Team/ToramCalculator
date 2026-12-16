import type { ActorRef, AnyStateMachine } from "xstate";
import { Reactor } from "~/lib/Reactor";
import type { AttributeContainer } from "../AttributeContainer/AttributeContainer";
import type { EventBus } from "../Event/EventBus";

export class GameReactor extends Reactor {
	readonly eventBus: EventBus;
	readonly btRuntime: BTRuntime;
	readonly attributes: AttributeContainer;
	readonly pipelineRuntime: PipelineRuntime;
	readonly fsm: ActorRef<AnyStateMachine>;
}
