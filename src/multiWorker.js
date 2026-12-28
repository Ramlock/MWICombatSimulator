// Runs every task (one zone at one tier, or one labyrinth monster at one room level) in a pool of workers, a fresh worker.js per task, and posts to the
// page: the averaged progress on the way, then the results in the order asked, or the first error, at which every other worker is ended.
// messageOf(task): what its worker.js adds to the start message; resultType: the type of the message that carries the results.
async function runAll(page, data, tasks, messageOf, resultType) {
    const queue = tasks.map((task, index) => ({ task, index }));
    const progress = tasks.map(() => 0);
    const results = new Array(tasks.length);
    const running = new Set();

    const runOne = ({ task, index }) => new Promise((resolve, reject) => {
        const simulationWorker = new Worker(new URL('worker.js', import.meta.url));
        running.add(simulationWorker);
        simulationWorker.onerror = (e) => reject(new Error(e.message || "The simulation worker did not start"));
        simulationWorker.onmessage = (event) => {
            if (event.data.type === "simulation_result") {
                progress[index] = 1;
                results[index] = event.data.simResult;
                simulationWorker.terminate();
                running.delete(simulationWorker);
                resolve();
            } else if (event.data.type === "simulation_progress") {
                progress[index] = event.data.progress;
                page.postMessage({ type: "simulation_progress", progress: progress.reduce((sum, p) => sum + p, 0) / progress.length });
            } else if (event.data.type === "simulation_error") {
                reject(event.data.error);
            }
        };
        simulationWorker.postMessage({
            type: "start_simulation",
            players: data.players,
            ...messageOf(task),
            extra: data.extra,
            simulationTimeLimit: data.simulationTimeLimit,
        });
    });
    const runQueue = async () => {
        while (queue.length > 0) await runOne(queue.shift());
    };

    try {
        const maxWorkers = navigator.hardwareConcurrency;
        console.log("maxWorkers: " + maxWorkers);
        await Promise.all(Array.from({ length: Math.min(maxWorkers, tasks.length) }, runQueue));
        page.postMessage({ type: resultType, simResults: results });
    } catch (e) {
        queue.length = 0;
        running.forEach((simulationWorker) => simulationWorker.terminate());
        console.log(e);
        page.postMessage({ type: "simulation_error", error: e });
    }
}

onmessage = async function (event) {
    switch (event.data.type) {
        case "start_simulation_all_zones":
            await runAll(this, event.data, event.data.zones, (zone) => ({ zone }), "simulation_result_allZones");
            break;
        case "start_simulation_all_labyrinths":
            await runAll(this, event.data, event.data.labyrinths, (labyrinth) => ({ labyrinth }), "simulation_result_allLabyrinths");
            break;
    }
};
