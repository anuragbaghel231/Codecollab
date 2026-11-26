import React from 'react';
import EditorPane from '../Editor/EditorPane';

/**
 * FileContentView
 * Re-exports EditorPane for backward compatibility with Phase 4 imports.
 */
const FileContentView = (props) => {
  return (
    <div className="w-full flex-1 min-w-0 min-h-0 flex flex-col">
      <EditorPane {...props} />
    </div>
  );
};

export default FileContentView;
