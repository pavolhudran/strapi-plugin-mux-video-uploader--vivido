import type { Core } from '@strapi/strapi';

import { PLUGIN_NAME } from './constants/index';
import { purgeStaleTextTracks } from './utils/text-track-cleanup';

const bootstrap = async ({ strapi }: { strapi: Core.Strapi }) => {
  // @ts-ignore - No types for global strapi variable
  if (Object.keys(strapi.plugins).indexOf('users-permissions') === -1) {
    throw new Error('The users-permissions plugin is required in order to use the Mux Video Uploader');
  }

  const actions = [
    // App
    {
      section: 'plugins',
      displayName: 'Read',
      uid: 'read',
      pluginName: PLUGIN_NAME,
    },
    {
      section: 'plugins',
      displayName: 'Create',
      uid: 'create',
      pluginName: PLUGIN_NAME,
    },
    {
      section: 'plugins',
      displayName: 'Update',
      uid: 'update',
      pluginName: PLUGIN_NAME,
    },
    {
      section: 'plugins',
      displayName: 'Delete',
      uid: 'delete',
      pluginName: PLUGIN_NAME,
    },
    // Settings
    {
      section: 'plugins',
      displayName: 'Read',
      subCategory: 'settings',
      uid: 'settings.read',
      pluginName: PLUGIN_NAME,
    },
    {
      section: 'plugins',
      displayName: 'Update',
      subCategory: 'settings',
      uid: 'settings.update',
      pluginName: PLUGIN_NAME,
    },
  ];

  // Commented out as this was causing issues in clustered instances of Strapi
  // Issue was due to multiple instances of the plugin stampeding Mux's API
  // rate limits.  Future work would include a manual invocation from the
  // plugin's settings page.
  // Disabled on purpose (vivido2-api#55): the sync is fixed and tested but must not run at boot.
  // sync();

  // Temporary subtitle rows older than a day are dead: their signed URL expired after two hours.
  // Runs at every boot and deletes nothing the second time. Never blocks the start.
  try {
    const purged = await purgeStaleTextTracks();
    if (purged > 0) {
      strapi.log.info(`[mux-video-uploader] text tracks: removed ${purged} temporary subtitle rows older than 24 h`);
    }
  } catch (error) {
    strapi.log.warn(`[mux-video-uploader] text tracks: cleanup failed (${(error as Error).message})`);
  }

  await strapi.admin.services.permission.actionProvider.registerMany(actions);
};

export default bootstrap;
