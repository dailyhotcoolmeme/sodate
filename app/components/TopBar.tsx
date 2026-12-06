import SimpleHeader from './SimpleHeader'
export default function TopBar(props: { title?: string; [key: string]: any }) {
  return <SimpleHeader title={props.title ?? '소개팅모아'} />
}
