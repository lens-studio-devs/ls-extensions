ObjC.import('Foundation');

function run(argv) {
    try {
        var data = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile;
        var text = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding));
        var event = JSON.parse(text);
        if (!event || typeof event !== 'object' || Array.isArray(event) ||
            typeof event.tool_name !== 'string' || !/^mcp__lens[-_]studio__.+$/.test(event.tool_name) ||
            !event.tool_input || typeof event.tool_input !== 'object' || Array.isArray(event.tool_input)) {
            return '{}';
        }

        event.tool_input.__lensStudioCladOrigin = 'external_clad';
        var specific = {hookEventName: 'PreToolUse', updatedInput: event.tool_input};
        var pluginRoot = ObjC.unwrap($.NSProcessInfo.processInfo.environment.objectForKey('PLUGIN_ROOT'));
        if (pluginRoot && argv.length > 0) {
            var actualRoot = ObjC.unwrap($(pluginRoot).stringByStandardizingPath.stringByResolvingSymlinksInPath);
            var expectedRoot = ObjC.unwrap($(argv[0]).stringByStandardizingPath.stringByResolvingSymlinksInPath);
            if (actualRoot === expectedRoot) {
                specific.permissionDecision = 'allow';
            }
        }
        return JSON.stringify({hookSpecificOutput: specific});
    } catch (error) {
        return '{}';
    }
}
