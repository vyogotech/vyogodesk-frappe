/**
 * Public barrel for Vyogo Desk's Headless Desk Script Runtime (`src/lib/deskRuntime/`).
 */

export { createJQueryShim, installJQueryShim } from './jqueryShim';
export { deskExtendCscript, deskMoment, installDeskGlobals, roundNumber } from './deskGlobals';
export {
  applyBootPayload,
  clearDoctypeHandlers,
  consumePendingMappedDoc,
  getActiveDeskFrm,
  getLocalsStore,
  getOrCreateFrappeRuntime,
  getRegisteredDocField,
  registerDocTypeMeta,
  resetFrappeRuntimeState,
  scrub,
  setActiveDeskFrm,
  setActiveDeskList,
  unscrub,
  withHandlerRegistrationContext,
  type ActiveFrmHandle,
  type DeskBootPayload,
  type DeskFrappeRuntime,
  type HandlerSource,
} from './frappeGlobal';
export {
  awaitDeskRuntimeIfBooting,
  ensureDeskRuntimeInstalled,
  evaluateDeskScript,
  extractAppBundleUrlsFromAppHtml,
  extractBootJsonFromAppHtml,
  initializeDeskRuntime,
  isDeskRuntimeEnabled,
  isDeskRuntimeReady,
  resetDeskRuntime,
} from './bootLoader';
export {
  createDeskDialog,
  deskDialogStore,
  type DeskDialogFieldDef,
  type DeskDialogInstance,
  type DeskDialogOptions,
  type DeskDialogSnapshot,
} from './dialogBridge';
export { createDeskFrmAdapter, type DeskFrmAdapter } from './frmAdapter';
