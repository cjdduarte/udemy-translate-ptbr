import { useState, useEffect } from 'react';
import { CompactPicker } from 'react-color';
import { DEFAULT_PROMPT_CONTEXT } from '../../utils/defaults';
import './index.scss';
import { Avatar, Switch, Divider, List, Input, Button } from 'antd';
import { SettingFilled, GithubFilled } from '@ant-design/icons';

const Popup = () => {
  const [status, setStatus] = useState(false)
  const [originFontColor, setOriginColor] = useState('#ffffff')
  const [translatedFontColor, setTranslatedFontColor] = useState('#ffff00')
  const [showOriginal, setShowOriginal] = useState(false)
  const [promptContext, setPromptContext] = useState('')

  useEffect(() => {
    chrome.storage.local.get(null, function (data) {
      setStatus(data?.status)
      setOriginColor(data?.originFontColor)
      setTranslatedFontColor(data?.translatedFontColor)
      setShowOriginal(!!data?.showOriginal)
      setPromptContext(data?.promptContext ?? DEFAULT_PROMPT_CONTEXT)
    })
  }, []);

  const saveContext = (value: string) => {
    setPromptContext(value)
    chrome.storage.local.set({ promptContext: value })
  }

  return (
    <div>
      <div className="header">
        <div className="left">
          <Avatar className="logo" src="/icon-128.png" alt="" />
          <div className="brand">Udemy Translate PT-BR</div>
        </div>
        <div className="right">
          <Button
            type="text"
            icon={<SettingFilled className="settings-icon" />}
            title="Configurações"
            aria-label="Configurações"
            onClick={() => chrome.runtime.openOptionsPage()}
          />
        </div>
      </div>
      <Divider className="divider" />
      <div>
        <div className="content">
          <Switch
            aria-label="Tradução"
            checkedChildren="Lig"
            unCheckedChildren="Desl"
            checked={status}
            onChange={(checked) => {
              setStatus(checked)
              chrome.storage.local.set({ status: checked })
            }}
          />
        </div>
        <List>
          <List.Item className="flex">
            <label htmlFor="showOriginal">Mostrar legenda original</label>
            <Switch
              id="showOriginal"
              checked={showOriginal}
              onChange={(checked) => {
                setShowOriginal(checked)
                chrome.storage.local.set({ showOriginal: checked })
              }}
            />
          </List.Item>
          <List.Item className="flex">
            <span>Cor do original</span>
            <CompactPicker
              color={originFontColor}
              onChangeComplete={(color) => {
                setOriginColor(color.hex)
                chrome.storage.local.set({ originFontColor: color.hex })
              }}
              className="CompactPicker"
            />
          </List.Item>
          <List.Item className="flex">
            <span>Cor da tradução</span>
            <CompactPicker
              color={translatedFontColor}
              onChangeComplete={(color) => {
                setTranslatedFontColor(color.hex)
                chrome.storage.local.set({ translatedFontColor: color.hex })
              }}
              className="CompactPicker"
            />
          </List.Item>
          <List.Item className="flex stack">
            <div className="field-label">
              <label htmlFor="promptContext">Contexto da aula</label>
              <Button
                type="link"
                size="small"
                className="restore"
                disabled={promptContext === DEFAULT_PROMPT_CONTEXT}
                onClick={() => saveContext(DEFAULT_PROMPT_CONTEXT)}
              >
                Restaurar padrão
              </Button>
            </div>
            <Input.TextArea
              id="promptContext"
              autoSize={{ minRows: 2, maxRows: 4 }}
              placeholder="Vazio: sem contexto extra"
              value={promptContext}
              onChange={(e) => saveContext(e.target.value)}
            />
          </List.Item>
          <List.Item>
            <a
              className="issues"
              href="https://github.com/cjdduarte/udemy-translate-ptbr/issues"
              target="_blank"
              rel="noreferrer"
            >
              <GithubFilled className="issues__icon" />
              Problemas?
            </a>
          </List.Item>
        </List>
      </div>
    </div>
  );
};

export default Popup;
