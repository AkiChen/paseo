# Conversation materials

An Explorer panel that follows the focused agent, listing outputs, attachments and referenced sources. Automatically adds an Explorer tab in the background for each workspace, preserving the active tab and sidebar visibility. It can also be opened from the Command Center. Outputs and sources can be collapsed independently. Selecting a material limits each expanded group to three visible rows with its own scroll area and displays the preview below.

The index lives per agent under `$PASEO_HOME/plugin-data/conversation-materials/` on the daemon. It refreshes when a turn ends or while the panel is open. It uses structured timeline evidence, not workspace-wide file scanning. File writes, edits, and complete inline Mermaid/mmd diagrams are outputs; user attachments, reads, web results and conversation links are sources. Successful shell generation can also be attributed from a reported local path and a matching file-writing call, including plotting scripts. Shell and plain-text references may be incomplete. Previously added items remain available, and the add RPC is retained.

Small, supported workspace deliverables are snapshotted when a turn completes or they are manually added. The copy is content-addressed. If Assets is installed and has a saved version for this agent, the index also includes its reference. The original file path remains available to copy or insert into a chat.

Inline diagrams are stored as content-addressed Markdown files and rendered using Paseo’s own Markdown preview. The compact preview also shows common raster images and text; larger files or other types open via Paseo's existing file panel. No model or external network call is made by the indexing code. A web URL opens only on the user's click.

Based on the reference extraction of [Paseo Essentials](https://github.com/KiritoKing/paseo-plugins/tree/49521113707d200cad826a7361361f2221222bd6/packages/paseo-ux) (MIT) and atomic storage and snapshot patterns from [Assets](https://github.com/TomYang1993/paseo-assets/tree/92b289b5298a5f8d78a17d34cc9d4fef5d8ab680) (MIT). See the included upstream license files.
