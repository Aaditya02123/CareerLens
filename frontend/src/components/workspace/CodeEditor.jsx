import { useMemo } from 'react'
import CodeMirror, { EditorView } from '@uiw/react-codemirror'
import { python } from '@codemirror/lang-python'
import { java } from '@codemirror/lang-java'
import { javascript } from '@codemirror/lang-javascript'
import { cpp } from '@codemirror/lang-cpp'

const syntax = { python, javascript, java, 'c++': cpp }

export default function CodeEditor({ language, value, onChange, readOnly, label = 'Solution source code' }) {
  const extensions = useMemo(() => [syntax[language](), EditorView.contentAttributes.of({'aria-label':label})], [language,label])
  return <div className="lab-editor">
    <CodeMirror value={value} onChange={onChange} extensions={extensions} theme="dark"
      readOnly={readOnly} height="360px" placeholder="Read standard input and write to standard output"
      aria-label={label} />
    <small>Esc then Tab to leave the editor · {value.length.toLocaleString()} / 32,000 characters</small>
  </div>
}
