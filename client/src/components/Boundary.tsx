import {Component,type ReactNode} from 'react';

/** Keeps a fault in one part from taking down the whole window. Shows `fallback` and tries again after a moment. */
export default class Boundary extends Component<{fallback:ReactNode;children:ReactNode},{failed:boolean}> {
  state={failed:false};
  timer?:number;
  static getDerivedStateFromError() {return {failed:true};}
  componentDidCatch() {
    window.clearTimeout(this.timer);
    this.timer=window.setTimeout(()=>this.setState({failed:false}),3000);
  }
  componentWillUnmount() {window.clearTimeout(this.timer);}
  render() {return this.state.failed?this.props.fallback:this.props.children;}
}
