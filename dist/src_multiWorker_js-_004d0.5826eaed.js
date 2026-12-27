/******/ (() => { // webpackBootstrap
/******/ 	var __webpack_modules__ = ({});
/************************************************************************/
/******/ 	// The require scope
/******/ 	var __webpack_require__ = {};
/******/ 	
/******/ 	// expose the modules object (__webpack_modules__)
/******/ 	__webpack_require__.m = __webpack_modules__;
/******/ 	
/************************************************************************/
/******/ 	/* webpack/runtime/get javascript chunk filename */
/******/ 	(() => {
/******/ 		// This function allow to reference async chunks
/******/ 		__webpack_require__.u = (chunkId) => {
/******/ 			// return url for filenames based on template
/******/ 			return "" + chunkId + "." + "005a67d7" + ".js";
/******/ 		};
/******/ 	})();
/******/ 	
/******/ 	/* webpack/runtime/global */
/******/ 	(() => {
/******/ 		__webpack_require__.g = (function() {
/******/ 			if (typeof globalThis === 'object') return globalThis;
/******/ 			try {
/******/ 				return this || new Function('return this')();
/******/ 			} catch (e) {
/******/ 				if (typeof window === 'object') return window;
/******/ 			}
/******/ 		})();
/******/ 	})();
/******/ 	
/******/ 	/* webpack/runtime/hasOwnProperty shorthand */
/******/ 	(() => {
/******/ 		__webpack_require__.o = (obj, prop) => (Object.prototype.hasOwnProperty.call(obj, prop))
/******/ 	})();
/******/ 	
/******/ 	/* webpack/runtime/publicPath */
/******/ 	(() => {
/******/ 		var scriptUrl;
/******/ 		if (__webpack_require__.g.importScripts) scriptUrl = __webpack_require__.g.location + "";
/******/ 		var document = __webpack_require__.g.document;
/******/ 		if (!scriptUrl && document) {
/******/ 			if (document.currentScript)
/******/ 				scriptUrl = document.currentScript.src;
/******/ 			if (!scriptUrl) {
/******/ 				var scripts = document.getElementsByTagName("script");
/******/ 				if(scripts.length) {
/******/ 					var i = scripts.length - 1;
/******/ 					while (i > -1 && (!scriptUrl || !/^http(s?):/.test(scriptUrl))) scriptUrl = scripts[i--].src;
/******/ 				}
/******/ 			}
/******/ 		}
/******/ 		// When supporting browsers where an automatic publicPath is not supported you must specify an output.publicPath manually via configuration
/******/ 		// or pass an empty string ("") and set the __webpack_public_path__ variable from your code to use your own logic.
/******/ 		if (!scriptUrl) throw new Error("Automatic publicPath is not supported in this browser");
/******/ 		scriptUrl = scriptUrl.replace(/#.*$/, "").replace(/\?.*$/, "").replace(/\/[^\/]+$/, "/");
/******/ 		__webpack_require__.p = scriptUrl;
/******/ 	})();
/******/ 	
/******/ 	/* webpack/runtime/importScripts chunk loading */
/******/ 	(() => {
/******/ 		__webpack_require__.b = self.location + "";
/******/ 		
/******/ 		// object to store loaded chunks
/******/ 		// "1" means "already loaded"
/******/ 		var installedChunks = {
/******/ 			"src_multiWorker_js-_004d0": 1
/******/ 		};
/******/ 		
/******/ 		// no chunk install function needed
/******/ 		// no chunk loading
/******/ 		
/******/ 		// no HMR
/******/ 		
/******/ 		// no HMR manifest
/******/ 	})();
/******/ 	
/************************************************************************/
/*!****************************!*\
  !*** ./src/multiWorker.js ***!
  \****************************/
// Runs every task (one zone at one tier, or one labyrinth monster at one room level) in a pool of workers, a fresh worker.js per task, and posts to the
// page: the averaged progress on the way, then the results in the order asked, or the first error, at which every other worker is ended.
// messageOf(task): what its worker.js adds to the start message; resultType: the type of the message that carries the results.
async function runAll(page, data, tasks, messageOf, resultType) {
    const queue = tasks.map((task, index) => ({ task, index }));
    const progress = tasks.map(() => 0);
    const results = new Array(tasks.length);
    const running = new Set();

    const runOne = ({ task, index }) => new Promise((resolve, reject) => {
        const simulationWorker = new Worker(new URL(/* worker import */ __webpack_require__.p + __webpack_require__.u("src_worker_js-_dd003"), __webpack_require__.b));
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

/******/ })()
;
//# sourceMappingURL=src_multiWorker_js-_004d0.5826eaed.js.map