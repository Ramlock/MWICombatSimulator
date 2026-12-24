// Items the game renamed after setups naming them were saved or exported: the test server's belts of early December 2026, renamed in the final
// patch with the same slots and power. Applied to the text of a setup where one enters the page: a paste, the kept group, the equipment sets.
const RENAMED = {
    small: '/items/talisman_belt',
    medium: '/items/dragon_belt',
    large: '/items/orions_belt',
};

// text: a setup's JSON text (a setup's text inside another one's included); anything else (null for nothing stored) comes back as it is.
export const renameOldItems = (text) => (typeof text === 'string' ? text.replace(/\/items\/(small|medium|large)_talisman_belt\b/g, (whole, size) => RENAMED[size]) : text);
