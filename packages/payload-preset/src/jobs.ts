import type { JobsConfig } from "payload";
import { isEditorOrAdmin } from "./access/roles";

export function createScheduledJobsConfig(): JobsConfig {
  return {
    access: {
      cancel: ({ req }) => isEditorOrAdmin(req.user),
      queue: ({ req }) => isEditorOrAdmin(req.user),
      run: ({ req }) => isEditorOrAdmin(req.user),
    },
    jobsCollectionOverrides: ({ defaultJobsCollection }) => ({
      ...defaultJobsCollection,
      access: {
        ...defaultJobsCollection.access,
        create: () => false,
        read: ({ req }) => isEditorOrAdmin(req.user),
        update: () => false,
        delete: ({ req }) => isEditorOrAdmin(req.user),
      },
    }),
    autoRun: [{ cron: "* * * * *", limit: 100, queue: "default" }],
  };
}
