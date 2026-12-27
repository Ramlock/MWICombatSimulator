import Heap from "heap-js";
import CheckBuffExpirationEvent from "./checkBuffExpirationEvent";
import CurseExpirationEvent from "./curseExpirationEvent";
import FuryExpirationEvent from "./furyExpirationEvent";
import WeakenExpirationEvent from "./weakenExpirationEvent";
import ProvokeExposeExpirationEvent from "./provokeExposeExpirationEvent";

// The buffs whose end has an event of its own, which also carries their stack count.
const OWN_END_EVENTS = [CurseExpirationEvent.type, FuryExpirationEvent.type, WeakenExpirationEvent.type, ProvokeExposeExpirationEvent.type];

class EventQueue {
    constructor() {
        this.minHeap = new Heap((a, b) => a.time - b.time);
    }

    addEvent(event) {
        this.minHeap.push(event);
    }

    getNextEvent() {
        return this.minHeap.pop();
    }

    containsEventOfType(type) {
        let heapEvents = this.minHeap.heapArray;

        return heapEvents.some((event) => event.type == type);
    }

    containsEventOfTypeAndHrid(type, hrid) {
        let heapEvents = this.minHeap.heapArray;
        return heapEvents.some((event) => event.type == type && event.hrid == hrid);
    }

    clear() {
        this.minHeap = new Heap((a, b) => a.time - b.time);
    }

    clearEventsForUnit(unit) {
        // The check that ends a buff stays: a unit that dies keeps its buffs through a revive. A buff whose end has an event of its own gets a
        // plain check in its place, so the stacks end here and the buff still runs out in time.
        const buffEnds = this.minHeap.heapArray.filter((event) => event.source == unit && OWN_END_EVENTS.includes(event.type));
        this.clearMatching((event) => (event.source == unit || event.target == unit) && event.type != CheckBuffExpirationEvent.type);
        buffEnds.forEach((event) => this.addEvent(new CheckBuffExpirationEvent(event.time, unit)));
    }

    clearEventsOfType(type) {
        this.clearMatching((event) => event.type == type);
    }

    clearMatching(fn) {
        let cleared = false;
        let heapEvents = this.minHeap.heapArray.slice(); // a snapshot: removal reorders the heap

        for (const event of heapEvents) {
            if (fn(event)) {
                this.minHeap.remove(event);
                cleared = true;
            }
        }
        return cleared;
    }

    getMatching(fn) {
        let heapEvents = this.minHeap.heapArray;
    
        for (const event of heapEvents) {
            if (fn(event)) {
                return event; 
            }
        }
    
        return null; 
    }
}

export default EventQueue;
