import { Redirect } from 'expo-router'

/** 종료된 자체 후기 주소로 들어온 이전 링크는 안전하게 돌아간다. */
export default function RetiredReviewScreen() { return <Redirect href="/my" /> }
