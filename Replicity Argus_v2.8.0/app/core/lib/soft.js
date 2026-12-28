'use strict';
/* A file of another module that is useful here but not needed: when it cannot be loaded, the substitute takes its place and
   the caller goes on without it. Usage: const X = soft(() => require(<file of the other module>), { read: () => null }); */
const logger = require('./logger');
module.exports = (load, substitute) => { try { return load(); } catch (e) { logger.warn(`Going on without a part of another module: ${String(e.message).split('\n')[0]}`); return substitute; } };
