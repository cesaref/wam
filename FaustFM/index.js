import { WebAudioModule } from './sdk/index.js';
import { CompositeAudioNode, ParamMgrFactory } from './sdk/parammgr.js';
import * as patch from "./cmaj_Faust__Cmajor_integration_example.js";
import { createPatchViewHolder } from "./cmaj_api/cmaj-patch-view.js"

const getBaseUrl = (relativeURL) => {
  const baseURL = relativeURL.href.substring(0, relativeURL.href.lastIndexOf('/'));
  return baseURL;
};

class CmajNode extends CompositeAudioNode
{
  constructor (context, options)
  {
    super (context, options);
  }

  setup (patchConnection, paramManagerNode)
  {
    this.patchConnection = patchConnection;

    const getInputWithPurpose = (purpose) =>
    {
      for (const i of this.patchConnection.inputEndpoints)
        if (i.purpose === purpose)
          return i.endpointID;
    }

    if (getInputWithPurpose ("audio in"))
      this.connect (this.patchConnection.audioNode, 0, 0);

    this._wamNode = paramManagerNode;
    this._output = this.patchConnection.audioNode;

    const midiEndpointID = getInputWithPurpose ("midi in");

    if (midiEndpointID)
    {
      this._wamNode.addEventListener('wam-midi', ({ detail }) =>
      {
        this.patchConnection.sendMIDIInputEvent (midiEndpointID, detail.data.bytes[2] | (detail.data.bytes[1] << 8) | (detail.data.bytes[0] << 16));
      });
    }
  }

  getState()
  {
    return new Promise ((data) =>
    {
      this.patchConnection.requestFullStoredState (msg => { data (msg); });
    });
  }

  setState(...args)
  {
    this.patchConnection.sendFullStoredState (...args);
  }
}

export default class CmajModule extends WebAudioModule
{
  async createAudioNode (options)
  {
    const node = new CmajNode(this.audioContext);

    this.patchConnection = await patch.createAudioWorkletNodePatchConnection (this.audioContext, "Faust__Cmajor_integration_example");

    const paramMgrNode = await ParamMgrFactory.create(this, this.buildParameterConfig());

    node.setup (this.patchConnection, paramMgrNode);

    return node;
  }

  async initialize (state)
  {
    const hasPurpose = (endpoints, purpose) =>
    {
      for (const i of endpoints)
        if (i.purpose === purpose)
          return true;

      return false;
    }

    const descriptor =
    {
      identifier:     patch.manifest.ID,
      name:           patch.manifest.name,
      description:    patch.manifest.description,
      version:        patch.manifest.version,
      vendor:         patch.manifest.manufacturer,
      isInstrument:   patch.manifest.isInstrument,
      thumbnail:      patch.manifest.icon,
      website:        patch.manifest.URL,
      hasMidiInput:   hasPurpose (patch.getInputEndpoints(), "midi in"),
      hasAudioInput:  hasPurpose (patch.getInputEndpoints(), "audio in"),
      hasMidiOutput:  hasPurpose (patch.getOutputEndpoints(), "midi out"),
      hasAudioOutput: hasPurpose (patch.getOutputEndpoints(), "audio out"),
    };

    Object.assign (this.descriptor, descriptor);
    return super.initialize(state);
  }

  buildParameterConfig()
  {
    const paramsConfig = {}, internalParamsConfig = {};

    const inputParameters  = this.patchConnection.inputEndpoints.filter (({ purpose }) => purpose === "parameter");

    inputParameters.forEach ((endpoint) =>
    {
      const minValue = endpoint.annotation.min ?? 0;
      const maxValue = endpoint.annotation.max ?? 1;
      const defaultValue = endpoint.annotation.init ?? minValue;

      // The ParamMgr gives an onChange callback the value minus max (0, minValue), which
      // is the offset it needs for an AudioParam's intrinsic value, so add it back here.
      // While the context is suspended, the ParamMgr passes on the internal defaultValue
      // without subtracting anything, so that's given with the offset already removed.
      const offset = Math.max (0, minValue);

      paramsConfig[endpoint.endpointID] = { defaultValue, minValue, maxValue };

      internalParamsConfig[endpoint.endpointID] =
      {
        defaultValue: defaultValue - offset,
        minValue,
        maxValue,
        onChange: (value) => { this.patchConnection.sendEventOrValue (endpoint.endpointID, value + offset); }
      };
    });

    return { paramsConfig, internalParamsConfig };
  }

  createGui()
  {
    return createPatchViewHolder (this.patchConnection);
  }

  destroyGui()
  {
  }
}
