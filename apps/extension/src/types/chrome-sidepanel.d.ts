declare namespace chrome {
	namespace sidePanel {
		function setPanelBehavior(options: { openPanelOnActionClick: boolean }): Promise<void>;
	}
}
